import { useEffect, useRef } from 'react';

const DEFAULT_FREEZE_TIMEOUT_MS = 4000;

/**
 * Detects a live camera stream that has stopped producing video frames.
 *
 * Uses `video.requestVideoFrameCallback` when supported (pausing while the
 * document is hidden so tab switches never cause false positives) and listens
 * to `track` `mute` / `unmute` events. Fires `onFrozen` once after
 * `timeoutMs` without frames (or while continuously muted).
 */
export function useFrameWatchdog({
  videoRef,
  stream,
  enabled = true,
  timeoutMs = DEFAULT_FREEZE_TIMEOUT_MS,
  startupTimeoutMs = timeoutMs,
  onFrozen,
}) {
  const onFrozenRef = useRef(onFrozen);
  onFrozenRef.current = onFrozen;

  useEffect(() => {
    if (!enabled || !stream) return undefined;

    const video = videoRef?.current;
    const track = stream.getVideoTracks?.()[0] ?? null;
    const hasRvfc = Boolean(video && typeof video.requestVideoFrameCallback === 'function');
    if (!hasRvfc && !track) return undefined;

    let stopped = false;
    let timer = null;
    let frameHandle = null;
    let hasReceivedFrame = false;
    const readTotalFrames = () => {
      const q = video?.getVideoPlaybackQuality?.();
      return typeof q?.totalVideoFrames === 'number' ? q.totalVideoFrames : null;
    };
    let lastTotalFrames = readTotalFrames();

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const cancelFrameLoop = () => {
      if (frameHandle !== null && video && typeof video.cancelVideoFrameCallback === 'function') {
        video.cancelVideoFrameCallback(frameHandle);
      }
      frameHandle = null;
    };

    const triggerFrozen = () => {
      if (stopped) return;
      const currentFrames = readTotalFrames();
      if (currentFrames !== null && lastTotalFrames !== null && currentFrames > lastTotalFrames) {
        lastTotalFrames = currentFrames;
        hasReceivedFrame = true;
        armTimer();
        return;
      }
      stopped = true;
      clearTimer();
      cancelFrameLoop();
      onFrozenRef.current?.();
    };

    function armTimer() {
      clearTimer();
      if (stopped || (typeof document !== 'undefined' && document.hidden)) return;
      const delay = hasReceivedFrame ? timeoutMs : startupTimeoutMs;
      timer = setTimeout(triggerFrozen, delay);
    }

    const onFrame = () => {
      if (stopped) return;
      hasReceivedFrame = true;
      const currentFrames = readTotalFrames();
      if (currentFrames !== null) lastTotalFrames = currentFrames;
      armTimer();
      frameHandle = video.requestVideoFrameCallback(onFrame);
    };

    if (hasRvfc) {
      frameHandle = video.requestVideoFrameCallback(onFrame);
      armTimer();
    }

    const onMute = () => armTimer();
    const onUnmute = () => {
      if (hasRvfc) armTimer();
      else clearTimer();
    };

    if (track) {
      track.addEventListener?.('mute', onMute);
      track.addEventListener?.('unmute', onUnmute);
      if (!hasRvfc && track.muted) armTimer();
    }

    const onVisibility = () => {
      if (document.hidden) clearTimer();
      else if (hasRvfc || track?.muted) armTimer();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    return () => {
      stopped = true;
      clearTimer();
      cancelFrameLoop();
      track?.removeEventListener?.('mute', onMute);
      track?.removeEventListener?.('unmute', onUnmute);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [enabled, startupTimeoutMs, stream, timeoutMs, videoRef]);
}
