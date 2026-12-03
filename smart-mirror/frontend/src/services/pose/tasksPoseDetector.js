/**
 * Local body detection & segmentation with @mediapipe/tasks-vision PoseLandmarker
 * (Apache-2.0, Google).
 *
 * Everything runs locally in the browser using vendored WASM (/mediapipe/wasm/)
 * and the vendored lite model (/models/pose_landmarker_lite.task): no CDN, no uploads.
 * Uses the GPU delegate when supported and falls back safely to CPU.
 */

const DEFAULT_BASE = import.meta.env?.BASE_URL ?? '/';
const defaultLoadVision = () => import('@mediapipe/tasks-vision');

function withTimeout(promise, timeoutMs, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function copySegmentationMask(mpMask) {
  if (!mpMask || !mpMask.width || !mpMask.height) return null;
  const size = mpMask.width * mpMask.height;
  const data = new Uint8Array(size);
  if (mpMask.hasFloat32Array?.()) {
    const src = mpMask.getAsFloat32Array();
    for (let i = 0; i < size && i < src.length; i += 1) {
      data[i] = Math.max(0, Math.min(255, Math.round(src[i] * 255)));
    }
    return { width: mpMask.width, height: mpMask.height, data };
  }
  if (mpMask.hasUint8Array?.() || typeof mpMask.getAsUint8Array === 'function') {
    const src = mpMask.getAsUint8Array();
    data.set(src.subarray(0, size));
    return { width: mpMask.width, height: mpMask.height, data };
  }
  return null;
}

/**
 * @param {object} [opts]
 * @param {string} [opts.wasmPath]
 * @param {string} [opts.modelPath]
 * @param {number} [opts.numPoses]
 * @param {boolean} [opts.enableSegmentation]
 * @param {'GPU'|'CPU'} [opts.delegate]
 * @param {number} [opts.timeoutMs]
 * @param {() => Promise<any>} [opts.loadVision]
 */
export async function createPoseDetector({
  wasmPath = `${DEFAULT_BASE}mediapipe/wasm`,
  modelPath = `${DEFAULT_BASE}models/pose_landmarker_lite.task`,
  numPoses = 3,
  enableSegmentation = true,
  delegate = 'GPU',
  timeoutMs = 20_000,
  loadVision = defaultLoadVision,
} = {}) {
  const { FilesetResolver, PoseLandmarker } = await withTimeout(
    loadVision(),
    timeoutMs,
    'MediaPipe Tasks Vision module load timed out',
  );
  const fileset = await withTimeout(
    FilesetResolver.forVisionTasks(wasmPath),
    timeoutMs,
    'MediaPipe Tasks Vision WASM setup timed out',
  );

  let closed = false;
  let activeDelegate = delegate;

  const createLandmarker = async (targetDelegate) => {
    const pending = PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelPath, delegate: targetDelegate },
      runningMode: 'VIDEO',
      numPoses,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
      outputSegmentationMasks: enableSegmentation,
    });
    // Ensure a late-resolving landmarker is closed if timeout/close happened first.
    pending.then((lm) => closed && lm.close()).catch(() => {});
    return withTimeout(pending, timeoutMs, `PoseLandmarker (${targetDelegate}) initialisation timed out`);
  };

  let landmarker;
  try {
    landmarker = await createLandmarker(delegate);
  } catch (err) {
    if (delegate !== 'GPU') throw err;
    console.warn('[body-detection] GPU delegate unavailable, falling back to CPU:', err?.message ?? err);
    activeDelegate = 'CPU';
    landmarker = await createLandmarker('CPU');
  }

  let lastTimestamp = -1;
  let cpuFallbackDone = activeDelegate === 'CPU';

  const nextTimestamp = () => {
    const now = Math.floor(performance.now());
    const ts = now > lastTimestamp ? now : lastTimestamp + 1;
    lastTimestamp = ts;
    return ts;
  };

  const detectFrame = async (source, { includeMask = false } = {}) => {
    if (closed || !source || source.readyState < 2 || !source.videoWidth) {
      return { landmarks: null, worldLandmarks: null, poses: [], mask: null };
    }
    const run = () => {
      const res = landmarker.detectForVideo(source, nextTimestamp());
      try {
        const poses = Array.isArray(res?.landmarks) ? res.landmarks : [];
        const worldPoses = Array.isArray(res?.worldLandmarks) ? res.worldLandmarks : [];
        const mask = includeMask && res?.segmentationMasks?.[0] ? copySegmentationMask(res.segmentationMasks[0]) : null;
        return {
          landmarks: poses[0] ?? null,
          worldLandmarks: worldPoses[0] ?? null,
          poses,
          mask,
        };
      } finally {
        res?.close?.();
      }
    };

    try {
      return run();
    } catch (err) {
      if (!cpuFallbackDone && activeDelegate === 'GPU') {
        cpuFallbackDone = true;
        console.warn('[body-detection] GPU inference failed, switching to CPU delegate:', err?.message ?? err);
        const prev = landmarker;
        activeDelegate = 'CPU';
        try {
          prev?.close();
        } catch {
          /* already closed */
        }
        landmarker = await createLandmarker('CPU');
        if (closed) return { landmarks: null, worldLandmarks: null, poses: [], mask: null };
        return run();
      }
      throw err;
    }
  };

  return {
    get delegate() {
      return activeDelegate;
    },
    detectFrame,
    async detectAll(source) {
      return (await detectFrame(source)).poses;
    },
    async detect(source) {
      return (await detectFrame(source)).landmarks;
    },
    close() {
      if (closed) return;
      closed = true;
      try {
        landmarker?.close();
      } catch {
        /* already closed */
      }
      landmarker = null;
    },
  };
}
