import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Box,
  CameraOff,
  CheckCircle2,
  MoveDown,
  MoveUp,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Unplug,
  UserRound,
  VideoOff,
  X,
} from 'lucide-react';
import { MirrorVideo } from './VideoSurface.jsx';
import { ThreeMirrorCanvas } from './ThreeMirrorCanvas.jsx';
import { Button } from '../ui/Button.jsx';
import { Spinner } from '../ui/Spinner.jsx';
import { CAMERA_STATUS } from '../../hooks/useCamera.js';
import { TRYON_STATUS } from '../../services/tryon/status.js';
import { useElementSize } from '../../hooks/useElementSize.js';
import { fitRect, resolveMirrorFit } from '../../utils/fitRect.js';
import { useBodyGuidance, BODY_STATUS } from '../../hooks/useBodyGuidance.js';
import { useFrameWatchdog } from '../../hooks/useFrameWatchdog.js';
import { GUIDANCE } from '../../services/pose/poseGuidance.js';

// contain (default): whole camera frame visible with a blurred fill.
// cover: fill the stage and crop.
const MIRROR_FIT = resolveMirrorFit(import.meta.env.VITE_MIRROR_FIT);
// Local MediaPipe body detection + 3D tracking; set VITE_BODY_DETECTION=off to disable.
const BODY_DETECTION = String(import.meta.env.VITE_BODY_DETECTION ?? 'on').toLowerCase() !== 'off';

const GUIDANCE_ICON = {
  [GUIDANCE.NO_PERSON]: UserRound,
  [GUIDANCE.PARTIAL]: ScanLine,
  [GUIDANCE.STEP_BACK]: MoveUp,
  [GUIDANCE.COME_CLOSER]: MoveDown,
  [GUIDANCE.MOVE_LEFT]: ArrowLeft,
  [GUIDANCE.MOVE_RIGHT]: ArrowRight,
  [GUIDANCE.GOOD]: CheckCircle2,
};

const CAMERA_MESSAGES = {
  [CAMERA_STATUS.DENIED]: {
    icon: CameraOff,
    title: 'Camera access is blocked',
    body: 'Staff: allow camera permission for this site in the browser settings, then tap Retry.',
  },
  [CAMERA_STATUS.UNAVAILABLE]: {
    icon: VideoOff,
    title: 'No camera found',
    body: 'Check that the camera is connected, then tap Retry.',
  },
  [CAMERA_STATUS.BUSY]: {
    icon: VideoOff,
    title: 'Camera is in use',
    body: 'Another application is using the camera. Close it, then tap Retry.',
  },
  [CAMERA_STATUS.DISCONNECTED]: {
    icon: Unplug,
    title: 'Camera disconnected',
    body: 'The camera stopped sending video. Reconnect it, then tap Retry.',
  },
  [CAMERA_STATUS.UNSUPPORTED]: {
    icon: VideoOff,
    title: 'Camera not supported here',
    body: 'Open the mirror over https or on localhost in a current browser.',
  },
  [CAMERA_STATUS.ERROR]: {
    icon: AlertTriangle,
    title: 'Camera error',
    body: 'Something went wrong starting the camera.',
  },
};

function CenterCard({ icon: Icon, title, body, note, children }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-ink-950/85 p-8">
      <div className="flex max-w-sm animate-rise flex-col items-center gap-3 text-center">
        {Icon && (
          <span className="mb-1 flex size-14 items-center justify-center rounded-full border hairline bg-ink-900">
            <Icon className="size-6 text-mute" strokeWidth={1.5} aria-hidden />
          </span>
        )}
        <p className="font-display text-3xl leading-tight text-bone">{title}</p>
        {body && <p className="text-sm leading-relaxed text-mute">{body}</p>}
        {note}
        {children && <div className="mt-2 flex gap-2">{children}</div>}
      </div>
    </div>
  );
}

/**
 * Corner brackets around the visible camera picture. tone="neutral" is the
 * static guide (no detection); "good"/"warn" reflect live body detection.
 */
function FramingGuide({ rect, tone = 'neutral' }) {
  const colour = { neutral: 'border-bone/35', good: 'border-ok/80', warn: 'border-warn/70' }[tone];
  const corner = `absolute size-10 transition-colors duration-300 ${colour}`;
  const inset = Math.min(rect.width, rect.height) * 0.06;
  return (
    <div
      className="pointer-events-none absolute"
      style={{ left: rect.x + inset, top: rect.y + inset, width: rect.width - inset * 2, height: rect.height - inset * 2 }}
      data-testid="framing-guide"
      data-tone={tone}
      aria-hidden
    >
      <span className={`${corner} left-0 top-0 rounded-tl-2xl border-l-2 border-t-2`} />
      <span className={`${corner} right-0 top-0 rounded-tr-2xl border-r-2 border-t-2`} />
      <span className={`${corner} bottom-0 left-0 rounded-bl-2xl border-b-2 border-l-2`} />
      <span className={`${corner} bottom-0 right-0 rounded-br-2xl border-b-2 border-r-2`} />
    </div>
  );
}

/** Live positioning message from body detection. */
function BodyGuidanceChip({ guidance, rect, compact }) {
  const Icon = GUIDANCE_ICON[guidance.state] ?? ScanLine;
  const good = guidance.state === GUIDANCE.GOOD;
  return (
    <div
      className="pointer-events-none absolute flex justify-center"
      style={{ left: rect.x, width: rect.width, top: rect.y + Math.min(rect.height * 0.1, 72) }}
    >
      <p
        role="status"
        aria-live="polite"
        data-testid="body-guidance"
        data-state={guidance.state}
        className={`glass inline-flex animate-fade-in items-center gap-2 rounded-full border px-4 py-2 font-semibold text-bone ${
          good ? 'border-ok/40' : 'border-warn/40'
        } ${compact ? 'text-xs' : 'text-base'}`}
      >
        <Icon className={`size-[1.15em] ${good ? 'text-ok' : 'text-warn'}`} aria-hidden />
        {guidance.text}
      </p>
    </div>
  );
}

export function MirrorStage({ camera, tryOn, wearingProduct, privacyNotice, onPresence, fit = MIRROR_FIT }) {
  const stageRef = useRef(null);
  const stageSize = useElementSize(stageRef);
  const [cameraSize, setCameraSize] = useState({ width: 1280, height: 720 });
  const videoRect = fitRect(stageSize, cameraSize, fit);
  const cameraVideoRef = useRef(null);

  const cameraLive = camera.status === CAMERA_STATUS.LIVE;
  const camMsg = CAMERA_MESSAGES[camera.status];
  const tryOnActive = Boolean(tryOn.activeProduct) && tryOn.status === TRYON_STATUS.ACTIVE;
  const tryOnLoading = Boolean(tryOn.activeProduct) && tryOn.status === TRYON_STATUS.LOADING;

  const body = useBodyGuidance({
    videoRef: cameraVideoRef,
    enabled: BODY_DETECTION && cameraLive,
    fps: tryOn.activeProduct ? 15 : 6,
    includeMask: Boolean(tryOn.activeProduct),
  });
  useFrameWatchdog({
    videoRef: cameraVideoRef,
    stream: camera.stream,
    enabled: cameraLive,
    timeoutMs: 10_000,
    startupTimeoutMs: 15_000,
    onFrozen: camera.reportFrozen,
  });

  const detecting = body.status === BODY_STATUS.ACTIVE && Boolean(body.guidance);
  const guideTone = detecting ? (body.guidance.state === GUIDANCE.GOOD ? 'good' : 'warn') : 'neutral';

  const presence =
    BODY_DETECTION && cameraLive && body.status === BODY_STATUS.ACTIVE && body.guidance
      ? body.guidance.state !== GUIDANCE.NO_PERSON
      : null;
  useEffect(() => {
    onPresence?.(presence);
  }, [onPresence, presence]);

  return (
    <section
      ref={stageRef}
      aria-label="Live mirror"
      data-fit={fit}
      data-body-detection={BODY_DETECTION ? body.status : 'disabled'}
      className="relative min-h-0 overflow-hidden rounded-[calc(var(--radius-card)+0.5rem)] border hairline bg-ink-900"
    >
      {/* Layer 1 — raw camera (mirrored like a real mirror) */}
      <MirrorVideo
        stream={camera.stream}
        mirrored
        fit={fit}
        label="Live camera"
        onVideoSize={setCameraSize}
        videoRef={cameraVideoRef}
      />

      {/* Layer 2 — Three.js 3D garment mesh + depth-occluder over the live camera */}
      {cameraLive && tryOn.activeProduct && (
        <ThreeMirrorCanvas
          product={tryOn.activeProduct}
          rect={videoRect}
          trackingRef={body.trackingRef}
          videoRef={cameraVideoRef}
          mirrored
          onReady={tryOn.markReady}
          onUnavailable={tryOn.markUnavailable}
          onError={tryOn.markError}
          onOrientationChange={tryOn.setOrientation}
        />
      )}

      {/* Readability gradients for overlays */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-ink-950/70 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-ink-950/80 to-transparent" />

      {cameraLive && !tryOnActive && !tryOnLoading && <FramingGuide rect={videoRect} tone={guideTone} />}
      {cameraLive && detecting && !tryOnLoading && !tryOn.error && (
        <BodyGuidanceChip guidance={body.guidance} rect={videoRect} compact={tryOnActive} />
      )}

      {/* Top-left: what the customer is looking at */}
      <div className="absolute left-4 top-4 flex flex-wrap items-center gap-2">
        {tryOnActive ? (
          <span
            className="glass inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-brass"
            data-testid="tryon-3d-badge"
          >
            <Box className="size-3.5" aria-hidden /> 3D try-on (local)
          </span>
        ) : cameraLive ? (
          <span className="glass inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-bone">
            <span className="size-1.5 rounded-full bg-ok" aria-hidden /> Live camera
          </span>
        ) : null}
        {tryOnActive && tryOn.orientation && (
          <span
            className="glass inline-flex items-center gap-1.5 rounded-full border hairline px-3 py-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-mute"
            data-testid="body-orientation"
          >
            {tryOn.orientation} view
          </span>
        )}
      </div>

      {/* Bottom caption */}
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 p-5 text-center">
        {tryOnActive && wearingProduct ? (
          <>
            <p className="text-[0.65rem] font-semibold uppercase tracking-[0.22em] text-mute">Now wearing (3D)</p>
            <p className="font-display text-3xl leading-none text-bone">{wearingProduct.name}</p>
          </>
        ) : cameraLive && !tryOnLoading && !tryOn.error ? (
          <p className="text-sm text-mute">Stand back so your whole outfit is in view, then choose a piece to try on in 3D.</p>
        ) : null}
        {tryOnActive && privacyNotice && (
          <p className="inline-flex items-center gap-1.5 text-[0.68rem] text-faint">
            <ShieldCheck className="size-3.5" aria-hidden />
            On-device 3D try-on &amp; body tracking · never recorded or uploaded
          </p>
        )}
      </div>

      {/* 3D engine loading */}
      {cameraLive && tryOnLoading && (
        <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center px-6" role="status" aria-live="polite">
          <div className="glass flex animate-fade-in items-center gap-3 rounded-2xl border hairline px-5 py-4">
            <Spinner className="size-5" />
            <p className="text-sm text-bone">Loading 3D garment…</p>
          </div>
        </div>
      )}

      {/* 3D / camera prerequisite error banner */}
      {cameraLive && tryOn.error && (
        <div className="absolute inset-x-4 top-16 flex justify-center" role="alert">
          <div className="glass flex w-full max-w-lg animate-rise items-start gap-3 rounded-2xl border border-err/30 p-4">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-err" strokeWidth={1.75} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-bone">{tryOn.error.customer ?? '3D try-on error'}</p>
              {tryOn.error.staff && <p className="mt-0.5 text-xs text-faint">Staff: {tryOn.error.staff}</p>}
              {tryOn.error.retryable && (
                <Button className="mt-3" icon={RefreshCw} onClick={tryOn.retry}>
                  Try again
                </Button>
              )}
            </div>
            <button
              type="button"
              onClick={tryOn.clearError}
              aria-label="Dismiss"
              className="flex size-8 shrink-0 items-center justify-center rounded-full text-faint hover:bg-white/5 hover:text-bone"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      )}

      {/* Camera states */}
      {camera.status === CAMERA_STATUS.REQUESTING && (
        <CenterCard title="Starting camera…" body="If prompted, allow camera access.">
          <Spinner className="size-6" />
        </CenterCard>
      )}
      {camera.status === CAMERA_STATUS.OFF && (
        <CenterCard icon={CameraOff} title="Camera is off" body="Turn it on to see yourself in the mirror.">
          <Button variant="primary" onClick={() => camera.start()}>
            Turn camera on
          </Button>
        </CenterCard>
      )}
      {camMsg && (
        <CenterCard
          icon={camMsg.icon}
          title={camMsg.title}
          body={camMsg.body}
          note={
            camera.reconnecting && (
              <p className="inline-flex items-center gap-2 text-xs font-medium text-brass" role="status" aria-live="polite">
                <Spinner className="size-3.5" />
                Reconnecting camera…
              </p>
            )
          }
        >
          {camera.status !== CAMERA_STATUS.UNSUPPORTED && (
            <Button variant="primary" icon={RefreshCw} onClick={camera.restart}>
              Retry
            </Button>
          )}
        </CenterCard>
      )}
    </section>
  );
}
