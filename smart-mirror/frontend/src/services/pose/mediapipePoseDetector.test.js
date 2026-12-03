// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createPoseDetector } from './mediapipePoseDetector.js';

function installFakePose({ onSend }) {
  let resultsCb = null;
  const instance = {
    setOptions: vi.fn(),
    onResults: vi.fn((cb) => {
      resultsCb = cb;
    }),
    initialize: vi.fn(async () => {}),
    send: vi.fn((arg) => onSend(arg, (res) => resultsCb?.(res))),
    close: vi.fn(),
  };
  window.Pose = function Pose() {
    return instance;
  };
  return {
    instance,
    emitResults: (res) => resultsCb?.(res),
  };
}

const fakeVideo = { readyState: 4, videoWidth: 1280, videoHeight: 720 };

afterEach(() => {
  delete window.Pose;
});

describe('mediapipePoseDetector', () => {
  test('returns poseLandmarks on successful send', async () => {
    const landmarks = [{ x: 0.5, y: 0.5, visibility: 0.9 }];
    installFakePose({
      onSend: async (_arg, deliver) => deliver({ poseLandmarks: landmarks }),
    });

    const detector = await createPoseDetector();
    await expect(detector.detect(fakeVideo)).resolves.toEqual(landmarks);
    detector.close();
  });

  test('clears pending resolver when pose.send() throws so subsequent calls stay clean', async () => {
    let shouldFail = true;
    const landmarks = [{ x: 0.4, y: 0.6, visibility: 0.9 }];
    const { emitResults } = installFakePose({
      onSend: async (_arg, deliver) => {
        if (shouldFail) throw new Error('wasm send error');
        deliver({ poseLandmarks: landmarks });
      },
    });

    const detector = await createPoseDetector();
    await expect(detector.detect(fakeVideo)).rejects.toThrow('wasm send error');

    // A stray onResults after a failed send must not retain or invoke the old resolver.
    expect(() => emitResults({ poseLandmarks: [{ x: 0, y: 0 }] })).not.toThrow();

    shouldFail = false;
    await expect(detector.detect(fakeVideo)).resolves.toEqual(landmarks);
    detector.close();
  });

  test('close() resolves an in-flight detect() with null', async () => {
    installFakePose({
      onSend: () => new Promise(() => {}),
    });

    const detector = await createPoseDetector();
    const pendingDetect = detector.detect(fakeVideo);
    await Promise.resolve();
    detector.close();
    await expect(pendingDetect).resolves.toBeNull();
  });
});
