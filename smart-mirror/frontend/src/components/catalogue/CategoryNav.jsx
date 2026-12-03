export function CategoryNav({ categories, active, onChange }) {
  const items = [{ slug: null, label: 'All' }, ...categories];
  return (
    <nav aria-label="Clothing categories" className="-mx-1 flex gap-2 overflow-x-auto scrollbar-none px-1 py-0.5">
      {items.map((c) => {
        const selected = active === c.slug;
        return (
          <button
            key={c.slug ?? 'all'}
            type="button"
            onClick={() => onChange(c.slug)}
            aria-pressed={selected}
            className={`h-11 shrink-0 rounded-full border px-5 text-sm font-semibold transition-colors duration-200 ${
              selected
                ? 'border-bone bg-bone text-ink-950'
                : 'hairline bg-ink-900 text-mute hover:bg-ink-800 hover:text-bone'
            }`}
          >
            {c.label}
            {typeof c.count === 'number' && (
              <span className={`ml-2 text-xs font-medium ${selected ? 'text-ink-950/50' : 'text-faint'}`}>{c.count}</span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
