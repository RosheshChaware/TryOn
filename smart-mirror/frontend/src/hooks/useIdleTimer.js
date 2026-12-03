import { useCallback, useEffect, useRef, useState } from 'react';

const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'];

/**
 * Inactivity detection for the kiosk.
 *
 * When body detection is active (`present !== null`):
 *  - `present === true` keeps the timer reset so a customer standing in front
 *    of the mirror (or turning for 360° views) is never timed out.
 *  - `present === false` starts the warning after `absentTimeoutMs` of no
 *    presence or touch, then ends the session after `warningMs`.
 *
 * When body detection is off/unavailable (`present == null`), falls back to
 * touch-only inactivity (`timeoutMs - warningMs` → warning → `onIdle`).
 */
export function useIdleTimer({
  enabled,
  timeoutMs = 120_000,
  absentTimeoutMs = 20_000,
  warningMs = 20_000,
  present = null,
  onIdle,
}) {
  const lastActivity = useRef(Date.now());
  const onIdleRef = useRef(onIdle);
  const presentRef = useRef(present);
  const firedRef = useRef(false);
  const [secondsLeft, setSecondsLeft] = useState(null);

  useEffect(() => {
    onIdleRef.current = onIdle;
  }, [onIdle]);

  useEffect(() => {
    presentRef.current = present;
    if (enabled && present === true) {
      lastActivity.current = Date.now();
      firedRef.current = false;
      setSecondsLeft((prev) => (prev === null ? prev : null));
    }
  }, [enabled, present]);

  const touch = useCallback(() => {
    lastActivity.current = Date.now();
    firedRef.current = false;
    setSecondsLeft((prev) => (prev === null ? prev : null));
  }, []);

  useEffect(() => {
    if (!enabled) {
      firedRef.current = false;
      setSecondsLeft(null);
      return;
    }
    lastActivity.current = Date.now();
    firedRef.current = false;
    EVENTS.forEach((e) => window.addEventListener(e, touch, { passive: true }));

    const tick = setInterval(() => {
      if (presentRef.current === true) {
        lastActivity.current = Date.now();
        firedRef.current = false;
        setSecondsLeft((prev) => (prev === null ? prev : null));
        return;
      }

      const quietLimitMs =
        presentRef.current === false
          ? Math.min(absentTimeoutMs, Math.max(0, timeoutMs - warningMs))
          : Math.max(0, timeoutMs - warningMs);
      const totalMs = quietLimitMs + warningMs;
      const remaining = totalMs - (Date.now() - lastActivity.current);

      if (remaining <= 0) {
        setSecondsLeft(null);
        if (!firedRef.current) {
          firedRef.current = true;
          onIdleRef.current?.();
        }
      } else if (remaining <= warningMs) {
        const next = Math.ceil(remaining / 1000);
        setSecondsLeft((prev) => (prev === next ? prev : next));
      } else {
        setSecondsLeft((prev) => (prev === null ? prev : null));
      }
    }, 500);

    return () => {
      clearInterval(tick);
      EVENTS.forEach((e) => window.removeEventListener(e, touch));
    };
  }, [enabled, timeoutMs, absentTimeoutMs, warningMs, touch]);

  return { secondsLeft, touch, poke: touch };
}
