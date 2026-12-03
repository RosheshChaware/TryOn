/**
 * Camera lifecycle: permission, device selection, restart, hot-unplug,
 * automatic reconnection, and guaranteed track cleanup (on stop, device switch
 * and unmount).
 *
 * Constraints request 1280x720 @30fps as `ideal` values for local MediaPipe
 * pose tracking and 3D garment alignment without blocking lower-res cameras.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export const CAMERA_STATUS = Object.freeze({
  OFF: 'off',
  REQUESTING: 'requesting',
  LIVE: 'live',
  DENIED: 'denied',
  UNAVAILABLE: 'unavailable', // no camera / constraints impossible
  BUSY: 'busy', // in use by another application
  DISCONNECTED: 'disconnected', // unplugged / track ended
  UNSUPPORTED: 'unsupported', // insecure context or no MediaDevices API
  ERROR: 'error',
});

const INITIAL_RECONNECT_MS = 3000;
const MAX_RECONNECT_MS = 15_000;

const stopStream = (stream) => stream?.getTracks().forEach((t) => t.stop());

function classify(err) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return CAMERA_STATUS.DENIED;
    case 'NotFoundError':
    case 'OverconstrainedError':
      return CAMERA_STATUS.UNAVAILABLE;
    case 'NotReadableError':
    case 'AbortError':
      return CAMERA_STATUS.BUSY;
    default:
      return CAMERA_STATUS.ERROR;
  }
}

export function useCamera({ width = 1280, height = 720, fps = 30, autoReconnect = true } = {}) {
  const [status, setStatus] = useState(CAMERA_STATUS.OFF);
  const [stream, setStream] = useState(null);
  const [devices, setDevices] = useState([]);
  const [deviceId, setDeviceId] = useState(null);
  const [error, setError] = useState(null);
  const [reconnecting, setReconnecting] = useState(false);

  const statusRef = useRef(CAMERA_STATUS.OFF);
  const streamRef = useRef(null);
  const deviceIdRef = useRef(null);
  const requestSeq = useRef(0);
  const wantedRef = useRef(false);
  const retryTimerRef = useRef(null);
  const retryDelayRef = useRef(INITIAL_RECONNECT_MS);
  const pendingDeviceChangeRef = useRef(false);

  const updateStatus = useCallback((next) => {
    const resolved = typeof next === 'function' ? next(statusRef.current) : next;
    statusRef.current = resolved;
    setStatus(resolved);
    return resolved;
  }, []);

  const updateDeviceId = useCallback((next) => {
    deviceIdRef.current = next;
    setDeviceId(next);
  }, []);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const supported = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  const refreshDevices = useCallback(async () => {
    if (!supported) return [];
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all.filter((d) => d.kind === 'videoinput');
      setDevices(cams);
      return cams;
    } catch {
      return [];
    }
  }, [supported]);

  const release = useCallback(() => {
    stopStream(streamRef.current);
    streamRef.current = null;
    setStream(null);
  }, []);

  const acquire = useCallback(
    async ({ requestedDeviceId = deviceIdRef.current, silent = false } = {}) => {
      if (!supported) {
        updateStatus(CAMERA_STATUS.UNSUPPORTED);
        setError('Camera access requires a secure context (https or localhost).');
        setReconnecting(false);
        return null;
      }
      const seq = ++requestSeq.current;
      release();
      if (!silent) {
        updateStatus(CAMERA_STATUS.REQUESTING);
        setError(null);
        setReconnecting(false);
      }

      try {
        const media = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            ...(requestedDeviceId ? { deviceId: { exact: requestedDeviceId } } : { facingMode: 'user' }),
            width: { ideal: width },
            height: { ideal: height },
            frameRate: { ideal: fps, max: fps },
          },
        });

        // A newer start()/stop() superseded this request.
        if (seq !== requestSeq.current || !wantedRef.current) {
          stopStream(media);
          return null;
        }

        const [track] = media.getVideoTracks();
        track.addEventListener('ended', () => {
          if (streamRef.current === media) {
            release();
            updateStatus(CAMERA_STATUS.DISCONNECTED);
            setError('The camera was disconnected.');
          }
        });

        streamRef.current = media;
        setStream(media);
        updateDeviceId(track.getSettings?.().deviceId ?? requestedDeviceId ?? null);
        updateStatus(CAMERA_STATUS.LIVE);
        setError(null);
        setReconnecting(false);
        retryDelayRef.current = INITIAL_RECONNECT_MS;
        refreshDevices(); // labels become available after permission
        return media;
      } catch (err) {
        if (seq !== requestSeq.current || !wantedRef.current) return null;
        // Remembered device vanished → fall back to the default camera once.
        if (requestedDeviceId && (err?.name === 'OverconstrainedError' || err?.name === 'NotFoundError')) {
          updateDeviceId(null);
          return acquire({ requestedDeviceId: null, silent });
        }
        const nextStatus = classify(err);
        if (silent) {
          if (nextStatus === CAMERA_STATUS.UNAVAILABLE) {
            updateStatus((prev) => (prev === CAMERA_STATUS.DISCONNECTED ? prev : CAMERA_STATUS.UNAVAILABLE));
          } else {
            updateStatus(nextStatus);
            setReconnecting(false);
          }
        } else {
          updateStatus(nextStatus);
        }
        setError(err?.message || 'Unable to start the camera.');
        return null;
      }
    },
    [fps, height, refreshDevices, release, supported, updateDeviceId, updateStatus, width],
  );

  const start = useCallback(
    async (requestedDeviceId = deviceIdRef.current) => {
      wantedRef.current = true;
      clearRetryTimer();
      retryDelayRef.current = INITIAL_RECONNECT_MS;
      return acquire({ requestedDeviceId, silent: false });
    },
    [acquire, clearRetryTimer],
  );

  const stop = useCallback(() => {
    wantedRef.current = false;
    requestSeq.current++;
    clearRetryTimer();
    pendingDeviceChangeRef.current = false;
    retryDelayRef.current = INITIAL_RECONNECT_MS;
    setReconnecting(false);
    release();
    updateStatus(CAMERA_STATUS.OFF);
    setError(null);
  }, [clearRetryTimer, release, updateStatus]);

  const restart = useCallback(() => start(deviceIdRef.current), [start]);

  /** Mark a live camera as disconnected when the frame watchdog detects a freeze. */
  const reportFrozen = useCallback(() => {
    if (!streamRef.current || statusRef.current !== CAMERA_STATUS.LIVE) return;
    requestSeq.current++;
    release();
    updateStatus(CAMERA_STATUS.DISCONNECTED);
    setError('The camera stopped sending video frames.');
  }, [release, updateStatus]);

  /** Cycle to the next available camera (kiosks with front + side cameras). */
  const switchDevice = useCallback(async () => {
    const cams = devices.length ? devices : await refreshDevices();
    if (cams.length < 2) return;
    const idx = cams.findIndex((d) => d.deviceId === deviceIdRef.current);
    const next = cams[(idx + 1) % cams.length];
    return start(next.deviceId);
  }, [devices, refreshDevices, start]);

  // Automatic reconnection when disconnected or unavailable during an active session.
  useEffect(() => {
    const shouldReconnect =
      autoReconnect &&
      supported &&
      wantedRef.current &&
      (status === CAMERA_STATUS.DISCONNECTED || status === CAMERA_STATUS.UNAVAILABLE);

    if (!shouldReconnect) {
      clearRetryTimer();
      pendingDeviceChangeRef.current = false;
      setReconnecting(false);
      return undefined;
    }

    let cancelled = false;
    let attempting = false;
    setReconnecting(true);
    retryDelayRef.current = Math.min(MAX_RECONNECT_MS, INITIAL_RECONNECT_MS * 2);

    const scheduleNext = (delay) => {
      clearRetryTimer();
      if (cancelled || !wantedRef.current) return;
      retryTimerRef.current = setTimeout(attemptReconnect, delay);
    };

    async function attemptReconnect() {
      if (cancelled || !wantedRef.current || attempting) return;
      attempting = true;
      const media = await acquire({ requestedDeviceId: deviceIdRef.current, silent: true });
      attempting = false;

      if (cancelled || media || !wantedRef.current) return;
      const current = statusRef.current;
      if (current !== CAMERA_STATUS.DISCONNECTED && current !== CAMERA_STATUS.UNAVAILABLE) return;

      if (pendingDeviceChangeRef.current) {
        pendingDeviceChangeRef.current = false;
        retryDelayRef.current = Math.min(MAX_RECONNECT_MS, INITIAL_RECONNECT_MS * 2);
        attemptReconnect();
        return;
      }

      const delay = retryDelayRef.current;
      retryDelayRef.current = Math.min(MAX_RECONNECT_MS, delay * 2);
      scheduleNext(delay);
    }

    scheduleNext(INITIAL_RECONNECT_MS);

    const onDeviceChange = () => {
      if (cancelled || !wantedRef.current) return;
      if (attempting) {
        pendingDeviceChangeRef.current = true;
        return;
      }
      clearRetryTimer();
      retryDelayRef.current = Math.min(MAX_RECONNECT_MS, INITIAL_RECONNECT_MS * 2);
      attemptReconnect();
    };

    const md = navigator.mediaDevices;
    md.addEventListener?.('devicechange', onDeviceChange);
    return () => {
      cancelled = true;
      clearRetryTimer();
      pendingDeviceChangeRef.current = false;
      md.removeEventListener?.('devicechange', onDeviceChange);
    };
  }, [acquire, autoReconnect, clearRetryTimer, refreshDevices, status, supported]);

  // Track plug / unplug for device list when not in reconnect mode.
  useEffect(() => {
    if (!supported) return;
    const md = navigator.mediaDevices;
    md.addEventListener?.('devicechange', refreshDevices);
    return () => md.removeEventListener?.('devicechange', refreshDevices);
  }, [refreshDevices, supported]);

  // Always release the camera and stop timers on unmount.
  useEffect(
    () => () => {
      wantedRef.current = false;
      clearRetryTimer();
      stopStream(streamRef.current);
    },
    [clearRetryTimer],
  );

  return { status, stream, error, devices, deviceId, reconnecting, start, stop, restart, reportFrozen, switchDevice, supported };
}
