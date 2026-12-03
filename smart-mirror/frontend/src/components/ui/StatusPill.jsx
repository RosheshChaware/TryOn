const TONES = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  err: 'bg-err',
  brass: 'bg-brass',
  mute: 'bg-faint',
};

/** Small dot + label status indicator. `pulse` animates the dot. */
export function StatusPill({ tone = 'mute', label, value, pulse = false, icon: Icon, className = '' }) {
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full border hairline bg-ink-900/80 px-3 py-1.5 text-xs font-medium text-mute ${className}`}
      role="status"
    >
      {Icon ? (
        <Icon className="size-3.5 text-mute" strokeWidth={1.75} aria-hidden />
      ) : (
        <span className={`size-1.5 rounded-full ${TONES[tone]} ${pulse ? 'animate-breathe' : ''}`} aria-hidden />
      )}
      <span className="uppercase tracking-[0.14em] text-[0.65rem] text-faint">{label}</span>
      {value && <span className="text-bone">{value}</span>}
    </div>
  );
}
