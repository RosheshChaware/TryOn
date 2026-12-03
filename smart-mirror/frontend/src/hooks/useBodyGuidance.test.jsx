// @vitest-environment jsdom
import { StrictMode } from 'react';
import { describe, expect, test, vi, afterEach } from 'vitest';
import { renderHook, waitFor, cleanup } from '@testing-library/react';
import { useBodyGuidance, BODY_STATUS } from './useBodyGuidance.js';
import { GUIDANCE, LM } from '../services/pose/poseGuidance.js';

afterEach(cleanup);

const fullBody = () => {
  const pts = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
  Object.assign(pts[LM.NOSE], { x: 0.5, y: 0.2 });
  Object.assign(pts[LM.L_SHOULDER], { x: 0.56, y: 0.32 });
  Object.assign(pts[LM.R_SHOULDER], { x: 0.44, y: 0.32 });
  Object.assign(pts[LM.L_HIP], { x: 0.54, y: 0.55 });
  Object.assign(pts[LM.R_HIP], { x: 0.46, y: 0.55 });
  Object.assign(pts[LM.L_ANKLE], { x: 0.54, y: 0.86 });
  Object.assign(pts[LM.R_ANKLE], { x: 0.46, y: 0.86 });
  return pts;
};

const video = { current: { videoWidth: 1280, videoHeight: 720, readyState: 4 } };

function fakeDetector(frames) {
  let i = 0;
  return {
    detect: vi.fn(async () => frames[Math.min(i++, frames.length - 1)]),
    close: vi.fn(),
  };
}

describe('useBodyGuidance', () => {
  test('does nothing while disabled', () => {
    const create = vi.fn();
    const { result } = renderHook(() => useBodyGuidance({ videoRef: video, enabled: false, createDetector: create }));
    expect(create).not.toHaveBeenCalled();
    expect(result.current.status).toBe(BODY_STATUS.OFF);
    expect(result.current.guidance).toBeNull();
  });

  test('loads the detector and reports live guidance from landmarks', async () => {
    const det = fakeDetector([fullBody()]);
    const { result } = renderHook(() =>
      useBodyGuidance({ videoRef: video, enabled: true, fps: 50, createDetector: async () => det }),
    );
    await waitFor(() => expect(result.current.guidance?.state).toBe(GUIDANCE.GOOD));
    expect(result.current.status).toBe(BODY_STATUS.ACTIVE);
    expect(det.detect).toHaveBeenCalledWith(video.current);
  });

  test('switches message only after consistent frames (no flicker)', async () => {
    const det = fakeDetector([fullBody(), null, fullBody(), null, null, null, null, null, null, null]);
    const { result } = renderHook(() =>
      useBodyGuidance({ videoRef: video, enabled: true, fps: 100, createDetector: async () => det }),
    );
    await waitFor(() => expect(result.current.guidance?.state).toBe(GUIDANCE.NO_PERSON), { timeout: 2000 });
    expect(det.detect.mock.calls.length).toBeGreaterThanOrEqual(9);
  });

  test('falls back to UNAVAILABLE when the model cannot load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = renderHook(() =>
      useBodyGuidance({ videoRef: video, enabled: true, createDetector: () => Promise.reject(new Error('wasm blocked')) }),
    );
    await waitFor(() => expect(result.current.status).toBe(BODY_STATUS.UNAVAILABLE));
    expect(result.current.guidance).toBeNull();
    warn.mockRestore();
  });

  test('stops detecting when disabled and closes the detector on unmount', async () => {
    const det = fakeDetector([fullBody()]);
    const { result, rerender, unmount } = renderHook(
      ({ enabled }) => useBodyGuidance({ videoRef: video, enabled, fps: 50, createDetector: async () => det }),
      { initialProps: { enabled: true } },
    );
    await waitFor(() => expect(result.current.guidance).not.toBeNull());
    rerender({ enabled: false });
    expect(result.current.guidance).toBeNull();
    const calls = det.detect.mock.calls.length;
    await new Promise((r) => setTimeout(r, 120));
    expect(det.detect.mock.calls.length).toBe(calls);
    unmount();
    expect(det.close).toHaveBeenCalled();
  });

  test('does not double-load the detector under React StrictMode', async () => {
    const det = fakeDetector([fullBody()]);
    const create = vi.fn(async () => det);
    const { result, unmount } = renderHook(
      () => useBodyGuidance({ videoRef: video, enabled: true, fps: 50, createDetector: create }),
      { wrapper: StrictMode },
    );

    await waitFor(() => expect(result.current.status).toBe(BODY_STATUS.ACTIVE));
    expect(create).toHaveBeenCalledTimes(1);

    unmount();
    expect(det.close).toHaveBeenCalledTimes(1);
  });

  test('populates trackingRef with worldLandmarks and segmentation mask via detectFrame', async () => {
    const body = fullBody();
    const mask = { width: 4, height: 4, data: new Uint8Array(16).fill(255) };
    const det = {
      detectFrame: vi.fn(async () => ({
        landmarks: body,
        worldLandmarks: body,
        poses: [body],
        mask,
      })),
      close: vi.fn(),
    };
    const { result, unmount } = renderHook(() =>
      useBodyGuidance({ videoRef: video, enabled: true, includeMask: true, fps: 50, createDetector: async () => det }),
    );

    await waitFor(() => expect(result.current.guidance?.state).toBe(GUIDANCE.GOOD));
    expect(det.detectFrame).toHaveBeenCalledWith(video.current, { includeMask: true });
    expect(result.current.trackingRef.current.landmarks).toEqual(body);
    expect(result.current.trackingRef.current.worldLandmarks).toEqual(body);
    expect(result.current.trackingRef.current.mask).toEqual(mask);
    unmount();
  });
});
