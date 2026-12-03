// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest';
import { act, renderHook, cleanup } from '@testing-library/react';
import { useTryOn } from './useTryOn.js';
import { TRYON_STATUS } from '../services/tryon/status.js';

const fakeStream = (id = 'cam-1') => ({ id, getVideoTracks: () => [{ readyState: 'live' }] });
const TEE = { id: 'essential-crew-tee-red', name: 'Essential Crew Tee', category: 't-shirts', colors: ['Red'], tags: [] };
const JEANS = { id: 'slim-jeans-indigo', name: 'Slim Tapered Jeans', category: 'jeans', colors: ['Indigo'], tags: [] };

afterEach(cleanup);

describe('useTryOn (local 3D)', () => {
  test('starts in idle state and activates loading → active when stream is live', () => {
    const { result } = renderHook((props) => useTryOn(props), {
      initialProps: { stream: fakeStream() },
    });
    expect(result.current.status).toBe(TRYON_STATUS.IDLE);
    expect(result.current.activeProductId).toBeNull();

    act(() => result.current.tryOn(TEE));
    expect(result.current.status).toBe(TRYON_STATUS.LOADING);
    expect(result.current.activeProductId).toBe(TEE.id);

    act(() => result.current.markReady());
    expect(result.current.status).toBe(TRYON_STATUS.ACTIVE);

    act(() => result.current.tryOn(JEANS));
    expect(result.current.status).toBe(TRYON_STATUS.ACTIVE);
    expect(result.current.activeProductId).toBe(JEANS.id);
  });

  test('requires a live camera stream', () => {
    const { result } = renderHook(() => useTryOn({ stream: null }));
    act(() => result.current.tryOn(TEE));
    expect(result.current.status).toBe(TRYON_STATUS.ERROR);
    expect(result.current.error.code).toBe('CAMERA_REQUIRED');
    expect(result.current.activeProduct).toBeNull();
  });

  test('reset and camera stop clear active 3D garment cleanly', () => {
    const { result, rerender } = renderHook((props) => useTryOn(props), {
      initialProps: { stream: fakeStream() },
    });
    act(() => result.current.tryOn(TEE));
    act(() => result.current.markReady());
    act(() => result.current.reset());
    expect(result.current.status).toBe(TRYON_STATUS.IDLE);
    expect(result.current.activeProduct).toBeNull();

    act(() => result.current.tryOn(JEANS));
    rerender({ stream: null });
    expect(result.current.status).toBe(TRYON_STATUS.IDLE);
    expect(result.current.activeProduct).toBeNull();
  });

  test('surfaces WebGL unavailable and render errors with retry/clear support', () => {
    const { result } = renderHook(() => useTryOn({ stream: fakeStream() }));
    act(() => result.current.tryOn(TEE));
    act(() => result.current.markUnavailable('No WebGL2'));
    expect(result.current.status).toBe(TRYON_STATUS.UNAVAILABLE);
    expect(result.current.error.retryable).toBe(false);

    act(() => result.current.clearError());
    expect(result.current.status).toBe(TRYON_STATUS.IDLE);
    expect(result.current.error).toBeNull();

    act(() => result.current.tryOn(TEE));
    act(() => result.current.markError('Context lost'));
    expect(result.current.status).toBe(TRYON_STATUS.ERROR);
    expect(result.current.error.retryable).toBe(true);

    act(() => result.current.retry());
    expect(result.current.activeProductId).toBe(TEE.id);
    expect(result.current.status).toBe(TRYON_STATUS.LOADING);
  });
});
