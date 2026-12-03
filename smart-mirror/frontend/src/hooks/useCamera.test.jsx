// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, renderHook, cleanup } from '@testing-library/react';
import { useCamera, CAMERA_STATUS } from './useCamera.js';

function createFakeTrack(id = 'cam-1') {
  const target = new EventTarget();
  return {
    kind: 'video',
    readyState: 'live',
    muted: false,
    stop: vi.fn(function stop() {
      this.readyState = 'ended';
    }),
    getSettings: () => ({ deviceId: id }),
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
}

function createFakeStream(id = 'cam-1') {
  const track = createFakeTrack(id);
  return {
    id,
    track,
    getTracks: () => [track],
    getVideoTracks: () => [track],
  };
}

function installMediaDevices(getUserMediaImpl) {
  const target = new EventTarget();
  const md = {
    getUserMedia: vi.fn(getUserMediaImpl),
    enumerateDevices: vi.fn(async () => [{ kind: 'videoinput', deviceId: 'cam-1', label: 'Webcam' }]),
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
  Object.defineProperty(navigator, 'mediaDevices', { value: md, configurable: true });
  return md;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useCamera auto-reconnect', () => {
  test('retries periodically with backoff up to 15 s when disconnected, then recovers', async () => {
    let available = true;
    const streams = [];
    const md = installMediaDevices(async () => {
      if (!available) throw new DOMException('Camera missing', 'NotFoundError');
      const s = createFakeStream(null);
      streams.push(s);
      return s;
    });

    const { result } = renderHook(() => useCamera());
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.status).toBe(CAMERA_STATUS.LIVE);
    expect(md.getUserMedia).toHaveBeenCalledTimes(1);

    // Unplug: track ends and getUserMedia fails until camera returns.
    available = false;
    act(() => {
      streams[0].track.dispatchEvent(new Event('ended'));
    });
    expect(result.current.status).toBe(CAMERA_STATUS.DISCONNECTED);
    expect(result.current.reconnecting).toBe(true);

    // 1st retry at +3 s (fails), schedules next in 6 s
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(md.getUserMedia).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe(CAMERA_STATUS.DISCONNECTED);

    // 2nd retry at +6 s (must not fire at +3 s)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(md.getUserMedia).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(md.getUserMedia).toHaveBeenCalledTimes(3);

    // 3rd retry at +12 s
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12000);
    });
    expect(md.getUserMedia).toHaveBeenCalledTimes(4);

    // 4th retry capped at 15 s (not 24 s)
    available = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(md.getUserMedia).toHaveBeenCalledTimes(5);
    expect(result.current.status).toBe(CAMERA_STATUS.LIVE);
    expect(result.current.reconnecting).toBe(false);
  });

  test('falls back to default camera if remembered deviceId is gone during reconnect', async () => {
    let onlyDefault = false;
    const streams = [];
    const md = installMediaDevices(async (constraints) => {
      if (onlyDefault && constraints?.video?.deviceId?.exact === 'cam-1') {
        throw new DOMException('Requested device not found', 'NotFoundError');
      }
      const s = createFakeStream(onlyDefault ? 'cam-2' : 'cam-1');
      streams.push(s);
      return s;
    });

    const { result } = renderHook(() => useCamera());
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.deviceId).toBe('cam-1');

    onlyDefault = true;
    act(() => {
      streams[0].track.dispatchEvent(new Event('ended'));
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(result.current.status).toBe(CAMERA_STATUS.LIVE);
    expect(result.current.deviceId).toBe('cam-2');
  });

  test('reportFrozen transitions LIVE → DISCONNECTED and triggers auto-reconnect', async () => {
    const md = installMediaDevices(async () => createFakeStream());
    const { result } = renderHook(() => useCamera());
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.status).toBe(CAMERA_STATUS.LIVE);

    act(() => {
      result.current.reportFrozen();
    });
    expect(result.current.status).toBe(CAMERA_STATUS.DISCONNECTED);
    expect(result.current.reconnecting).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(md.getUserMedia).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe(CAMERA_STATUS.LIVE);
  });

  test('reconnects immediately on devicechange when disconnected or unavailable', async () => {
    let available = false;
    const md = installMediaDevices(async () => {
      if (!available) throw new DOMException('Camera missing', 'NotFoundError');
      return createFakeStream();
    });

    const { result } = renderHook(() => useCamera());
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.status).toBe(CAMERA_STATUS.UNAVAILABLE);
    expect(result.current.reconnecting).toBe(true);
    expect(md.getUserMedia).toHaveBeenCalledTimes(1);

    available = true;
    await act(async () => {
      md.dispatchEvent(new Event('devicechange'));
      await Promise.resolve();
    });
    expect(result.current.status).toBe(CAMERA_STATUS.LIVE);
    expect(result.current.reconnecting).toBe(false);
    expect(md.getUserMedia).toHaveBeenCalledTimes(2);
  });

  test('stops retrying when stop() (End Session) is called', async () => {
    const md = installMediaDevices(async () => {
      throw new DOMException('Camera missing', 'NotFoundError');
    });

    const { result } = renderHook(() => useCamera());
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.status).toBe(CAMERA_STATUS.UNAVAILABLE);
    expect(result.current.reconnecting).toBe(true);

    act(() => {
      result.current.stop();
    });
    expect(result.current.status).toBe(CAMERA_STATUS.OFF);
    expect(result.current.reconnecting).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
      md.dispatchEvent(new Event('devicechange'));
    });
    expect(md.getUserMedia).toHaveBeenCalledTimes(1);
  });

  test('does not auto-reconnect when autoReconnect is false or permission is denied', async () => {
    const md = installMediaDevices(async () => {
      throw new DOMException('Denied', 'NotAllowedError');
    });

    const { result } = renderHook(() => useCamera());
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.status).toBe(CAMERA_STATUS.DENIED);
    expect(result.current.reconnecting).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(md.getUserMedia).toHaveBeenCalledTimes(1);
  });
});
