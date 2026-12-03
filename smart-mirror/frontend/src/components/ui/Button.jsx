const VARIANTS = {
  primary: 'bg-brass text-ink-950 hover:bg-[#d6b57d] active:bg-[#b8955c]',
  secondary: 'bg-ink-800 text-bone border hairline hover:bg-ink-700 active:bg-ink-850',
  ghost: 'bg-transparent text-mute hover:text-bone hover:bg-white/5',
  danger: 'bg-transparent text-err border border-err/40 hover:bg-err/10 active:bg-err/15',
};

const SIZES = {
  md: 'h-11 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-14 px-6 text-base gap-2.5 rounded-2xl',
};

export function Button({ variant = 'secondary', size = 'md', icon: Icon, children, className = '', ...props }) {
  return (
    <button
      type="button"
      className={`inline-flex shrink-0 items-center justify-center font-semibold tracking-tight whitespace-nowrap transition-[background-color,color,transform,opacity] duration-200 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-35 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...props}
    >
      {Icon && <Icon className="size-[1.15em] shrink-0" strokeWidth={1.75} aria-hidden />}
      {children}
    </button>
  );
}
