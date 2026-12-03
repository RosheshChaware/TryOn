// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, renderHook, cleanup } from '@testing-library/react';
import { useIdleTimer } from './useIdleTimer.js';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useIdleTimer', () => {
  test('presence keeps the timer reset beyond timeoutMs and absentTimeoutMs', () => {
    const onIdle = vi.fn();
    const { result } = renderHook(
      ({ present }) =>
        useIdleTimer({
          enabled: true,
          timeoutMs: 30_000,
          absentTimeoutMs: 10_000,
          warningMs: 5_000,
          present,
          onIdle,
        }),
      { initialProps: { present: true } },
    );

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current.secondsLeft).toBeNull();
    expect(onIdle).not.toHaveBeenCalled();
  });

  test('absence triggers the warning after absentTimeoutMs and ends after warningMs', () => {
    const onIdle = vi.fn();
    const { result } = renderHook(
      ({ present }) =>
        useIdleTimer({
          enabled: true,
          timeoutMs: 120_000,
          absentTimeoutMs: 20_000,
          warningMs: 10_000,
          present,
          onIdle,
        }),
      { initialProps: { present: false } },
    );

    act(() => {
      vi.advanceTimersByTime(19_500);
    });
    expect(result.current.secondsLeft).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(result.current.secondsLeft).toBe(10);
    expect(onIdle).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(result.current.secondsLeft).toBeNull();
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  test('person returning during the warning cancels countdown and keeps session alive', () => {
    const onIdle = vi.fn();
    const { result, rerender } = renderHook(
      ({ present }) =>
        useIdleTimer({
          enabled: true,
          timeoutMs: 120_000,
          absentTimeoutMs: 20_000,
          warningMs: 10_000,
          present,
          onIdle,
        }),
      { initialProps: { present: false } },
    );

    act(() => {
      vi.advanceTimersByTime(22_000);
    });
    expect(result.current.secondsLeft).toBe(8);

    rerender({ present: true });
    expect(result.current.secondsLeft).toBeNull();

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(result.current.secondsLeft).toBeNull();
    expect(onIdle).not.toHaveBeenCalled();
  });

  test('leaving after being present starts the absent countdown from departure', () => {
    const onIdle = vi.fn();
    const { result, rerender } = renderHook(
      ({ present }) =>
        useIdleTimer({
          enabled: true,
          timeoutMs: 120_000,
          absentTimeoutMs: 20_000,
          warningMs: 10_000,
          present,
          onIdle,
        }),
      { initialProps: { present: true } },
    );

    act(() => {
      vi.advanceTimersByTime(45_000);
    });
    expect(result.current.secondsLeft).toBeNull();

    rerender({ present: false });
    act(() => {
      vi.advanceTimersByTime(19_000);
    });
    expect(result.current.secondsLeft).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1_500);
    });
    expect(result.current.secondsLeft).toBe(10);
  });

  test('touch and poke reset the countdown', () => {
    const onIdle = vi.fn();
    const { result } = renderHook(() =>
      useIdleTimer({
        enabled: true,
        timeoutMs: 30_000,
        absentTimeoutMs: 10_000,
        warningMs: 5_000,
        present: false,
        onIdle,
      }),
    );

    act(() => {
      vi.advanceTimersByTime(11_000);
    });
    expect(result.current.secondsLeft).toBe(4);

    act(() => {
      result.current.touch();
    });
    expect(result.current.secondsLeft).toBeNull();

    act(() => {
      vi.advanceTimersByTime(11_000);
    });
    expect(result.current.secondsLeft).toBe(4);

    act(() => {
      result.current.poke();
    });
    expect(result.current.secondsLeft).toBeNull();
  });

  test('falls back to touch-only timeoutMs when presence detection is unavailable (null)', () => {
    const onIdle = vi.fn();
    const { result } = renderHook(() =>
      useIdleTimer({
        enabled: true,
        timeoutMs: 30_000,
        absentTimeoutMs: 10_000,
        warningMs: 10_000,
        present: null,
        onIdle,
      }),
    );

    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    // Must NOT warn after absentTimeoutMs (10 s) when detection is unavailable.
    expect(result.current.secondsLeft).toBeNull();

    act(() => {
      vi.advanceTimersByTime(6_000);
    });
    expect(result.current.secondsLeft).toBe(9);

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onIdle).toHaveBeenCalledTimes(1);
  });
});
