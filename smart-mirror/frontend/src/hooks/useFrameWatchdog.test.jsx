// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, renderHook, cleanup } from '@testing-library/react';
import { useFrameWatchdog } from './useFrameWatchdog.js';

function makeVideoWithRvfc() {
  let nextId = 1;
  const callbacks = new Map();
  const video = {
    requestVideoFrameCallback: vi.fn((cb) => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    }),
    cancelVideoFrameCallback: vi.fn((id) => {
      callbacks.delete(id);
    }),
    emitFrame() {
      const pending = [...callbacks.values()];
      callbacks.clear();
      pending.forEach((cb) => cb(performance.now(), {}));
    },
  };
  return video;
}

function makeStream(muted = false) {
  const target = new EventTarget();
  const track = {
    kind: 'video',
    readyState: 'live',
    muted,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent(evt) {
      if (evt.type === 'mute') track.muted = true;
      if (evt.type === 'unmute') track.muted = false;
      return target.dispatchEvent(evt);
    },
  };
  return {
    track,
    getVideoTracks: () => [track],
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useFrameWatchdog', () => {
  test('does not fire while requestVideoFrameCallback continues delivering frames', () => {
    const video = makeVideoWithRvfc();
    const stream = makeStream();
    const onFrozen = vi.fn();

    renderHook(() =>
      useFrameWatchdog({ videoRef: { current: video }, stream, enabled: true, timeoutMs: 4000, onFrozen }),
    );

    for (let i = 0; i < 6; i += 1) {
      act(() => {
        vi.advanceTimersByTime(2000);
        video.emitFrame();
      });
    }
    expect(onFrozen).not.toHaveBeenCalled();
  });

  test('fires onFrozen once after 4 s without frames', () => {
    const video = makeVideoWithRvfc();
    const stream = makeStream();
    const onFrozen = vi.fn();

    renderHook(() =>
      useFrameWatchdog({ videoRef: { current: video }, stream, enabled: true, timeoutMs: 4000, onFrozen }),
    );

    act(() => {
      vi.advanceTimersByTime(2000);
      video.emitFrame();
    });
    expect(onFrozen).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(3999);
    });
    expect(onFrozen).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onFrozen).toHaveBeenCalledTimes(1);

    // Must not fire repeatedly once triggered.
    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(onFrozen).toHaveBeenCalledTimes(1);
  });

  test('detects track mute and cancels if unmuted before timeout', () => {
    const stream = makeStream(false);
    const onFrozen = vi.fn();

    renderHook(() =>
      useFrameWatchdog({ videoRef: { current: {} }, stream, enabled: true, timeoutMs: 4000, onFrozen }),
    );

    act(() => {
      stream.track.dispatchEvent(new Event('mute'));
      vi.advanceTimersByTime(2500);
    });
    expect(onFrozen).not.toHaveBeenCalled();

    act(() => {
      stream.track.dispatchEvent(new Event('unmute'));
      vi.advanceTimersByTime(5000);
    });
    expect(onFrozen).not.toHaveBeenCalled();

    act(() => {
      stream.track.dispatchEvent(new Event('mute'));
      vi.advanceTimersByTime(4000);
    });
    expect(onFrozen).toHaveBeenCalledTimes(1);
  });

  test('pauses watchdog while document is hidden and resumes when visible', () => {
    const video = makeVideoWithRvfc();
    const stream = makeStream();
    const onFrozen = vi.fn();

    renderHook(() =>
      useFrameWatchdog({ videoRef: { current: video }, stream, enabled: true, timeoutMs: 4000, onFrozen }),
    );

    act(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(10_000);
    });
    expect(onFrozen).not.toHaveBeenCalled();

    act(() => {
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(4000);
    });
    expect(onFrozen).toHaveBeenCalledTimes(1);
  });

  test('does not false-trigger when totalVideoFrames advances during a main-thread stall', () => {
    const video = makeVideoWithRvfc();
    let totalVideoFrames = 0;
    video.getVideoPlaybackQuality = () => ({ totalVideoFrames });
    const stream = makeStream();
    const onFrozen = vi.fn();

    renderHook(() =>
      useFrameWatchdog({ videoRef: { current: video }, stream, enabled: true, timeoutMs: 4000, onFrozen }),
    );

    // Media pipeline kept decoding frames even though rVFC callback was delayed.
    totalVideoFrames = 60;
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(onFrozen).not.toHaveBeenCalled();

    // Now frames genuinely stop advancing for 4 s -> triggers frozen.
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(onFrozen).toHaveBeenCalledTimes(1);
  });

  test('cancels frame callback and timers on unmount', () => {
    const video = makeVideoWithRvfc();
    const stream = makeStream();
    const onFrozen = vi.fn();

    const { unmount } = renderHook(() =>
      useFrameWatchdog({ videoRef: { current: video }, stream, enabled: true, timeoutMs: 4000, onFrozen }),
    );
    unmount();

    expect(video.cancelVideoFrameCallback).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onFrozen).not.toHaveBeenCalled();
  });

  test('allows longer startupTimeoutMs before first frame while keeping timeoutMs afterwards', () => {
    const video = makeVideoWithRvfc();
    const stream = makeStream();
    const onFrozen = vi.fn();

    renderHook(() =>
      useFrameWatchdog({
        videoRef: { current: video },
        stream,
        enabled: true,
        timeoutMs: 4000,
        startupTimeoutMs: 10_000,
        onFrozen,
      }),
    );

    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(onFrozen).not.toHaveBeenCalled();

    act(() => {
      video.emitFrame();
      vi.advanceTimersByTime(4000);
    });
    expect(onFrozen).toHaveBeenCalledTimes(1);
  });
});
