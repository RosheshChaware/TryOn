/**
 * React binding for the local 3D virtual try-on engine.
 *
 * All tracking and Three.js rendering run locally on the kiosk with zero
 * cloud APIs or billing. Automatically clears on Reset, End Session, or
 * camera loss.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { TRYON_STATUS } from '../services/tryon/status.js';

export function useTryOn({ stream } = {}) {
  const [status, setStatus] = useState(TRYON_STATUS.IDLE);
  const [activeProduct, setActiveProduct] = useState(null);
  const [error, setError] = useState(null);
  const [orientation, setOrientation] = useState(null);

  const streamRef = useRef(stream);
  const lastProductRef = useRef(null);

  const reset = useCallback(() => {
    setActiveProduct(null);
    setStatus(TRYON_STATUS.IDLE);
    setError(null);
    setOrientation(null);
  }, []);

  const tryOn = useCallback((product) => {
    if (!product) return;
    lastProductRef.current = product;
    if (!streamRef.current) {
      setActiveProduct(null);
      setStatus(TRYON_STATUS.ERROR);
      setError({
        code: 'CAMERA_REQUIRED',
        customer: 'Turn the camera on to use virtual try-on.',
        retryable: true,
      });
      return;
    }
    setError(null);
    setActiveProduct(product);
    setStatus((prev) => (prev === TRYON_STATUS.ACTIVE ? TRYON_STATUS.ACTIVE : TRYON_STATUS.LOADING));
  }, []);

  const retry = useCallback(() => {
    if (lastProductRef.current) tryOn(lastProductRef.current);
  }, [tryOn]);

  const clearError = useCallback(() => {
    setError(null);
    setStatus((s) => (s === TRYON_STATUS.ERROR || s === TRYON_STATUS.UNAVAILABLE ? TRYON_STATUS.IDLE : s));
  }, []);

  const markReady = useCallback(() => {
    setStatus((s) => (s === TRYON_STATUS.LOADING ? TRYON_STATUS.ACTIVE : s));
  }, []);

  const markUnavailable = useCallback((message = '3D rendering requires WebGL support.') => {
    setActiveProduct(null);
    setOrientation(null);
    setStatus(TRYON_STATUS.UNAVAILABLE);
    setError({
      code: 'WEBGL_UNAVAILABLE',
      customer: '3D virtual try-on is unavailable on this display.',
      staff: message,
      retryable: false,
    });
  }, []);

  const markError = useCallback((message = '3D rendering interrupted.') => {
    setActiveProduct(null);
    setOrientation(null);
    setStatus(TRYON_STATUS.ERROR);
    setError({
      code: 'RENDER_ERROR',
      customer: 'Could not display the 3D garment. Please try again.',
      staff: message,
      retryable: true,
    });
  }, []);

  // Camera stopped or switched → clear active 3D garment cleanly.
  useEffect(() => {
    if (streamRef.current !== stream) {
      streamRef.current = stream;
      if (!stream) reset();
    }
  }, [stream, reset]);

  return {
    status,
    activeProduct,
    activeProductId: activeProduct?.id ?? null,
    error,
    orientation,
    setOrientation,
    tryOn,
    retry,
    reset,
    clearError,
    markReady,
    markUnavailable,
    markError,
  };
}
