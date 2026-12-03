import { Hand, ShieldCheck } from 'lucide-react';
import { Monogram } from '../ui/Monogram.jsx';

/**
 * Attract / home screen. The camera is OFF here — it starts only when a
 * customer taps to begin, and is released again when the session ends.
 */
export function IdleScreen({ storeName, privacyNotice, onStart }) {
  return (
    <button
      type="button"
      onClick={onStart}
      className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden bg-ink-950 px-8 py-10 text-center focus-visible:outline-none"
      aria-label="Tap to start your session"
    >
      {/* Arched mirror frame */}
      <div
        className="pointer-events-none absolute left-1/2 top-[14%] h-[62%] w-[min(68vw,62vh)] -translate-x-1/2 rounded-t-full border border-white/[0.07] bg-gradient-to-b from-white/[0.035] to-transparent"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute left-1/2 top-[16%] h-[58%] w-[min(60vw,55vh)] -translate-x-1/2 rounded-t-full border border-brass/15"
        aria-hidden
      />

      <div className="relative flex animate-fade-in items-center gap-3">
        <Monogram className="size-10" />
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-mute">{storeName}</p>
      </div>

      <div className="relative flex flex-col items-center gap-6">
        <h1 className="animate-rise font-display text-[clamp(3.5rem,11vmin,9rem)] leading-[0.92] tracking-tight text-bone">
          Step in.
          <br />
          <em className="text-brass">Try anything on.</em>
        </h1>
        <p className="max-w-md animate-rise text-base leading-relaxed text-mute [animation-delay:120ms]">
          See the collection fitted on you in real-time 3D — directly on this mirror.
        </p>

        <span className="relative mt-6 flex animate-rise items-center gap-3 rounded-full bg-bone px-8 py-4 text-base font-semibold text-ink-950 [animation-delay:220ms]">
          <span className="absolute inset-0 -z-10 animate-ping rounded-full bg-bone/20 [animation-duration:2.4s]" aria-hidden />
          <Hand className="size-5" strokeWidth={1.75} aria-hidden />
          Tap to start
        </span>
      </div>

      <p className="relative flex max-w-xl items-start gap-2 text-left text-xs leading-relaxed text-faint">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
        <span>The camera turns on only after you tap. {privacyNotice}</span>
      </p>
    </button>
  );
}
