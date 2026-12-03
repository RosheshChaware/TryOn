import { useEffect, useRef, useState } from 'react';
import { evaluatePose, createGuidanceSmoother } from '../services/pose/poseGuidance.js';

export const BODY_STATUS = {
  OFF: 'off',
  LOADING: 'loading',
  ACTIVE: 'active',
  UNAVAILABLE: 'unavailable',
};

const loadDefaultDetector = () =>
  import('../services/pose/tasksPoseDetector.js').then((m) => m.createPoseDetector());

/**
 * Runs local pose & segmentation tracking on the camera <video> and returns
 * positioning guidance plus a zero-rerender `trackingRef` for the 3D engine.
 * Pauses while the page is hidden. If the model can't load it reports
 * UNAVAILABLE and the UI falls back to the static framing guide.
 */
export function useBodyGuidance({
  videoRef,
  enabled,
  mirrored = true,
  fps = 6,
  includeMask = false,
  createDetector = loadDefaultDetector,
}) {
  const [status, setStatus] = useState(BODY_STATUS.OFF);
  const [guidance, setGuidance] = useState(null);
  const trackingRef = useRef({ landmarks: null, worldLandmarks: null, poses: [], mask: null, timestamp: 0 });
  const detectorRef = useRef(null);
  const loadPromiseRef = useRef(null);
  const mountedRef = useRef(true);
  const createRef = useRef(createDetector);
  createRef.current = createDetector;
  const includeMaskRef = useRef(includeMask);
  includeMaskRef.current = includeMask;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (detectorRef.current) {
        detectorRef.current.close();
        detectorRef.current = null;
        loadPromiseRef.current = null;
      }
    };
  }, []);

  // Load the detector once, on first use; keep it for later sessions.
  // Reuse any in-flight promise so React StrictMode's dev double-effect does
  // not load MediaPipe twice.
  useEffect(() => {
    if (!enabled) return undefined;
    if (detectorRef.current) {
      setStatus(BODY_STATUS.ACTIVE);
      return undefined;
    }
    let cancelled = false;
    setStatus(BODY_STATUS.LOADING);

    if (!loadPromiseRef.current) {
      loadPromiseRef.current = createRef.current().then(
        (d) => {
          if (!mountedRef.current) {
            d.close();
            loadPromiseRef.current = null;
            return null;
          }
          detectorRef.current = d;
          return d;
        },
        (err) => {
          loadPromiseRef.current = null;
          throw err;
        },
      );
    }

    loadPromiseRef.current
      .then((d) => {
        if (cancelled || !d) return;
        setStatus(BODY_STATUS.ACTIVE);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[body-detection] unavailable, using static framing guide:', err?.message ?? err);
        setStatus(BODY_STATUS.UNAVAILABLE);
      });

    return () => {
      cancelled = true;
      if (!detectorRef.current) setStatus(BODY_STATUS.OFF);
    };
  }, [enabled]);

  // Detection loop.
  useEffect(() => {
    if (!enabled || status !== BODY_STATUS.ACTIVE) {
      setGuidance(null);
      trackingRef.current = { landmarks: null, worldLandmarks: null, poses: [], mask: null, timestamp: 0 };
      return undefined;
    }
    const smoother = createGuidanceSmoother();
    let stopped = false;
    let timer;
    const interval = 1000 / fps;

    const tick = async () => {
      if (stopped) return;
      const started = performance.now();
      if (!document.hidden && detectorRef.current) {
        try {
          const det = detectorRef.current;
          const frame = det.detectFrame
            ? await det.detectFrame(videoRef.current, { includeMask: includeMaskRef.current })
            : {
                landmarks: await det.detect(videoRef.current),
                worldLandmarks: null,
                poses: [],
                mask: null,
              };
          if (stopped) return;
          trackingRef.current = { ...frame, timestamp: performance.now() };
          // null landmarks with no video frame yet: keep the last message.
          if (frame.landmarks !== null || videoRef.current?.videoWidth) {
            setGuidance(smoother.push(evaluatePose(frame.landmarks, { mirrored })));
          }
        } catch (err) {
          console.warn('[body-detection] frame failed:', err?.message ?? err);
        }
      }
      timer = setTimeout(tick, Math.max(0, interval - (performance.now() - started)));
    };
    timer = setTimeout(tick, 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [enabled, status, fps, mirrored, videoRef]);

  return { status, guidance, trackingRef };
}
