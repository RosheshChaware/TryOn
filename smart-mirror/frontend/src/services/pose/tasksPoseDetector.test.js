import { describe, expect, test, vi } from 'vitest';
import { createPoseDetector } from './tasksPoseDetector.js';

const fakeVideo = { readyState: 4, videoWidth: 1280, videoHeight: 720 };

function makePose(offset = 0) {
  return Array.from({ length: 33 }, (_, i) => ({ x: 0.5 + offset, y: i / 33, z: -0.1, visibility: 0.9 }));
}

function makeFakeVision({ onCreate, onDetect } = {}) {
  const instances = [];
  const FilesetResolver = {
    forVisionTasks: vi.fn(async (wasmPath) => ({ wasmPath })),
  };
  const PoseLandmarker = {
    createFromOptions: vi.fn(async (fileset, options) => {
      if (onCreate) await onCreate(options, fileset);
      const lm = {
        options,
        detectForVideo: vi.fn((source, ts) => {
          if (onDetect) return onDetect(source, ts, options);
          return { landmarks: [makePose()], worldLandmarks: [makePose()], close: vi.fn() };
        }),
        close: vi.fn(),
      };
      instances.push(lm);
      return lm;
    }),
  };
  return { FilesetResolver, PoseLandmarker, instances };
}

describe('tasksPoseDetector', () => {
  test('loads local wasm + model with GPU delegate, numPoses > 1, and segmentation enabled', async () => {
    const pose1 = makePose(0);
    const pose2 = makePose(0.2);
    const world1 = makePose(0.05);
    const closeResult = vi.fn();
    const mask = {
      width: 2,
      height: 2,
      hasFloat32Array: () => true,
      getAsFloat32Array: () => new Float32Array([0, 0.5, 1, 0.2]),
    };
    const vision = makeFakeVision({
      onDetect: () => ({
        landmarks: [pose1, pose2],
        worldLandmarks: [world1],
        segmentationMasks: [mask],
        close: closeResult,
      }),
    });

    const detector = await createPoseDetector({
      wasmPath: '/mediapipe/wasm',
      modelPath: '/models/pose_landmarker_lite.task',
      loadVision: async () => vision,
    });

    expect(vision.FilesetResolver.forVisionTasks).toHaveBeenCalledWith('/mediapipe/wasm');
    expect(vision.PoseLandmarker.createFromOptions).toHaveBeenCalledWith(
      { wasmPath: '/mediapipe/wasm' },
      expect.objectContaining({
        baseOptions: { modelAssetPath: '/models/pose_landmarker_lite.task', delegate: 'GPU' },
        runningMode: 'VIDEO',
        numPoses: 3,
        outputSegmentationMasks: true,
      }),
    );
    expect(detector.delegate).toBe('GPU');

    await expect(detector.detect(fakeVideo)).resolves.toEqual(pose1);
    await expect(detector.detectAll(fakeVideo)).resolves.toEqual([pose1, pose2]);

    const frame = await detector.detectFrame(fakeVideo, { includeMask: true });
    expect(frame.landmarks).toEqual(pose1);
    expect(frame.worldLandmarks).toEqual(world1);
    expect(frame.poses).toEqual([pose1, pose2]);
    expect(frame.mask.width).toBe(2);
    expect(frame.mask.height).toBe(2);
    expect(Array.from(frame.mask.data)).toEqual([0, 128, 255, 51]);
    expect(closeResult).toHaveBeenCalledTimes(3);

    // Strictly monotonic timestamps across consecutive calls.
    const timestamps = vision.instances[0].detectForVideo.mock.calls.map((c) => c[1]);
    expect(timestamps[1]).toBeGreaterThan(timestamps[0]);
    expect(timestamps[2]).toBeGreaterThan(timestamps[1]);

    detector.close();
    expect(vision.instances[0].close).toHaveBeenCalledTimes(1);
  });

  test('falls back safely to CPU delegate when GPU initialisation fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const vision = makeFakeVision({
      onCreate: async (options) => {
        if (options.baseOptions.delegate === 'GPU') throw new Error('WebGL2 unavailable');
      },
    });

    const detector = await createPoseDetector({ loadVision: async () => vision });
    expect(detector.delegate).toBe('CPU');
    expect(vision.PoseLandmarker.createFromOptions).toHaveBeenCalledTimes(2);
    await expect(detector.detect(fakeVideo)).resolves.toHaveLength(33);
    detector.close();
    warn.mockRestore();
  });

  test('falls back to CPU delegate if GPU inference throws during detection', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const pose1 = makePose();
    const vision = makeFakeVision({
      onDetect: (_source, _ts, options) => {
        if (options.baseOptions.delegate === 'GPU') throw new Error('GPU context lost');
        return { landmarks: [pose1] };
      },
    });

    const detector = await createPoseDetector({ loadVision: async () => vision });
    expect(detector.delegate).toBe('GPU');

    await expect(detector.detect(fakeVideo)).resolves.toEqual(pose1);
    expect(detector.delegate).toBe('CPU');
    expect(vision.instances[0].close).toHaveBeenCalledTimes(1);
    detector.close();
    expect(vision.instances[1].close).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test('propagates error when both GPU and CPU delegates fail to load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const vision = makeFakeVision({
      onCreate: async () => {
        throw new Error('model load failed');
      },
    });

    await expect(createPoseDetector({ loadVision: async () => vision })).rejects.toThrow('model load failed');
    expect(vision.PoseLandmarker.createFromOptions).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  test('returns null / empty frame for unready video or after close()', async () => {
    const vision = makeFakeVision();
    const detector = await createPoseDetector({ loadVision: async () => vision });

    await expect(detector.detect(null)).resolves.toBeNull();
    await expect(detector.detect({ readyState: 1, videoWidth: 1280 })).resolves.toBeNull();
    await expect(detector.detect({ readyState: 4, videoWidth: 0 })).resolves.toBeNull();
    expect(vision.instances[0].detectForVideo).not.toHaveBeenCalled();

    detector.close();
    detector.close(); // idempotent
    expect(vision.instances[0].close).toHaveBeenCalledTimes(1);
    await expect(detector.detect(fakeVideo)).resolves.toBeNull();
    await expect(detector.detectAll(fakeVideo)).resolves.toEqual([]);
    await expect(detector.detectFrame(fakeVideo, { includeMask: true })).resolves.toEqual({
      landmarks: null,
      worldLandmarks: null,
      poses: [],
      mask: null,
    });
  });

  test('returns null when no pose is detected', async () => {
    const vision = makeFakeVision({
      onDetect: () => ({ landmarks: [] }),
    });
    const detector = await createPoseDetector({ loadVision: async () => vision });
    await expect(detector.detect(fakeVideo)).resolves.toBeNull();
    await expect(detector.detectAll(fakeVideo)).resolves.toEqual([]);
    detector.close();
  });
});
