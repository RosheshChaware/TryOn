import { useEffect, useRef } from 'react';
import { createBodyRigSmoother, extractBodyRig } from '../../services/pose/bodyRig.js';

const loadEngineModule = () => import('../../services/tryon3d/tryOnEngine.js');

function sampleVideoAmbient(videoEl, canvas, ctx) {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) return null;
  try {
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let lumLeftRaw = 0;
    let lumRightRaw = 0;
    const halfW = canvas.width / 2;
    const pixels = data.length / 4 || 1;
    for (let i = 0; i < data.length; i += 4) {
      const pxIdx = i / 4;
      const x = pxIdx % canvas.width;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      rSum += r;
      gSum += g;
      bSum += b;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (x < halfW) lumLeftRaw += l;
      else lumRightRaw += l;
    }
    const rAvg = rSum / (pixels * 255);
    const gAvg = gSum / (pixels * 255);
    const bAvg = bSum / (pixels * 255);
    const luminance = 0.2126 * rAvg + 0.7152 * gAvg + 0.0722 * bAvg;
    const mean = (rAvg + gAvg + bAvg) / 3 || 1;
    const blendNeutral = (c) => 1 + (c / mean - 1) * 0.45;
    // Note: raw x < halfW maps to mirrored screen +X (right side) -> directional key light bias
    const halfPx = (pixels / 2) * 255 || 1;
    const dirBias = (lumLeftRaw - lumRightRaw) / halfPx;
    const dirX = Math.abs(dirBias) > 0.05 ? Math.max(-460, Math.min(460, dirBias * 1400)) : 320;
    return {
      luminance,
      r: blendNeutral(rAvg),
      g: blendNeutral(gAvg),
      b: blendNeutral(bAvg),
      dirX,
    };
  } catch {
    return null;
  }
}

/**
 * Transparent Three.js/WebGL overlay aligned strictly to `rect` (`videoRect`)
 * over the mirrored camera preview. Lazy-loads the GLTF 3D engine on demand
 * and disposes all GPU geometries, materials, and textures cleanly on unmount.
 */
export function ThreeMirrorCanvas({
  product,
  rect,
  trackingRef,
  videoRef,
  mirrored = true,
  onReady,
  onUnavailable,
  onError,
  onOrientationChange,
}) {
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const rectRef = useRef(rect);
  rectRef.current = rect;
  const productRef = useRef(product);
  productRef.current = product;
  const videoElRef = useRef(videoRef);
  videoElRef.current = videoRef;
  const callbacksRef = useRef({ onReady, onUnavailable, onError, onOrientationChange });
  callbacksRef.current = { onReady, onUnavailable, onError, onOrientationChange };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    let cancelled = false;
    let rafId = null;
    const smoother = createBodyRigSmoother();
    let lastOrientation = null;
    let lastTick = performance.now();
    let lastAmbientTick = 0;
    const sampleCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (sampleCanvas) {
      sampleCanvas.width = 16;
      sampleCanvas.height = 9;
    }
    const sampleCtx = sampleCanvas?.getContext?.('2d', { willReadFrequently: true }) ?? null;

    loadEngineModule()
      .then(async ({ createLocalTryOnEngine, detectWebGLSupport }) => {
        if (cancelled) return;
        if (!detectWebGLSupport()) {
          callbacksRef.current.onUnavailable?.('WebGL2/WebGL context is unavailable on this browser.');
          return;
        }
        const initial = rectRef.current;
        const engine = createLocalTryOnEngine({
          canvas,
          width: Math.max(1, Math.round(initial.width || 1280)),
          height: Math.max(1, Math.round(initial.height || 720)),
          mirrored,
          onContextLost: () => callbacksRef.current.onError?.('WebGL context was lost.'),
        });
        engineRef.current = engine;

        if (productRef.current) {
          await engine.setProduct(productRef.current);
          if (cancelled) return;
        }
        callbacksRef.current.onReady?.();

        const loop = (now) => {
          if (cancelled) return;
          const dt = Math.max(0.004, Math.min(0.1, (now - lastTick) / 1000));
          lastTick = now;

          if (sampleCanvas && sampleCtx && now - lastAmbientTick >= 500) {
            lastAmbientTick = now;
            const ambient = sampleVideoAmbient(videoElRef.current?.current, sampleCanvas, sampleCtx);
            if (ambient) engine.setCameraAmbient(ambient);
          }

          const curRect = rectRef.current;
          const frame = trackingRef?.current;
          if (frame?.landmarks && curRect?.width > 0 && curRect?.height > 0) {
            const rawRig = extractBodyRig(frame.landmarks, frame.worldLandmarks, {
              mirrored,
              viewport: { width: curRect.width, height: curRect.height },
              mask: frame.mask ?? null,
            });
            const rig = smoother.push(rawRig, now);
            const nextOrient = rig?.orientation ?? null;
            if (nextOrient !== lastOrientation) {
              lastOrientation = nextOrient;
              callbacksRef.current.onOrientationChange?.(nextOrient);
            }
            engine.updateTracking({ rig, mask: frame.mask ?? null, dt });
          } else {
            smoother.reset();
            if (lastOrientation !== null) {
              lastOrientation = null;
              callbacksRef.current.onOrientationChange?.(null);
            }
            engine.updateTracking({ rig: null, mask: null, dt });
          }

          rafId = requestAnimationFrame(loop);
        };
        rafId = requestAnimationFrame(loop);
      })
      .catch((err) => {
        if (cancelled) return;
        callbacksRef.current.onError?.(err?.message ?? 'Failed to initialize 3D engine');
      });

    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [mirrored, trackingRef]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return undefined;
    let active = true;
    engine
      .setProduct(product ?? null)
      .then(() => {
        if (active && product) callbacksRef.current.onReady?.();
      })
      .catch((err) => {
        if (active) callbacksRef.current.onError?.(err?.message ?? 'Failed to load 3D garment asset');
      });
    return () => {
      active = false;
    };
  }, [product]);

  useEffect(() => {
    if (!rect?.width || !rect?.height) return;
    engineRef.current?.resize(Math.max(1, Math.round(rect.width)), Math.max(1, Math.round(rect.height)));
  }, [rect?.width, rect?.height]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="tryon-3d-canvas"
      aria-label={product ? `3D virtual try-on: ${product.name}` : '3D virtual try-on'}
      className="pointer-events-none absolute"
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
      }}
    />
  );
}
