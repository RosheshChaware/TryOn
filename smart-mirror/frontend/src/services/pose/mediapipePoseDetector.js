/**
 * Local body detection with MediaPipe Pose (Apache-2.0, Google).
 *
 * Everything runs in the browser (WebAssembly + the bundled "lite" model),
 * served from this app's own /mediapipe/pose/ folder: no CDN, no uploads.
 * Camera frames never leave the device for this feature.
 *
 * The legacy @mediapipe/pose package is a classic script that defines
 * window.Pose, so it's loaded with a <script> tag rather than bundled.
 */

const BASE = `${import.meta.env?.BASE_URL ?? '/'}mediapipe/pose/`;
let scriptPromise = null;

function loadScript(src) {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'));
  if (window.Pose) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.onload = () => (window.Pose ? resolve() : reject(new Error('MediaPipe Pose did not initialise')));
      s.onerror = () => reject(new Error(`Could not load ${src}`));
      document.head.appendChild(s);
    }).catch((e) => {
      scriptPromise = null;
      throw e;
    });
  }
  return scriptPromise;
}

/**
 * @returns {Promise<{ detect(source: HTMLVideoElement): Promise<Array|null>, close(): void }>}
 */
export async function createPoseDetector({ basePath = BASE, timeoutMs = 20000 } = {}) {
  await loadScript(`${basePath}pose.js`);
  const pose = new window.Pose({ locateFile: (file) => `${basePath}${file}` });
  pose.setOptions({
    modelComplexity: 0, // lite model (bundled), fast enough for kiosk PCs without a GPU
    smoothLandmarks: true,
    enableSegmentation: false,
    selfieMode: false, // landmarks in raw camera coordinates; guidance handles mirroring
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });

  let pending = null;
  pose.onResults((results) => {
    pending?.(results.poseLandmarks ?? null);
    pending = null;
  });

  let timer;
  await Promise.race([
    pose.initialize(),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('MediaPipe Pose initialisation timed out')), timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));

  let closed = false;
  return {
    async detect(source) {
      if (closed || !source || source.readyState < 2 || !source.videoWidth) return null;
      const result = new Promise((resolve) => {
        pending = resolve;
      });
      try {
        const send = Promise.resolve(pose.send({ image: source }));
        send.catch(() => {});
        return await Promise.race([result, send.then(() => result)]);
      } finally {
        pending = null;
      }
    },
    close() {
      if (closed) return;
      closed = true;
      pending?.(null);
      pending = null;
      try {
        pose.close();
      } catch {
        /* already closed */
      }
    },
  };
}
