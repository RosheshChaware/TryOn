import { Check, Sparkles } from 'lucide-react';
import { ProductImage } from './ProductImage.jsx';
import { formatPrice } from '../../utils/format.js';

export function ProductCard({ product, categoryLabel, selected, wearing, onSelect, index = 0 }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(product)}
      aria-pressed={selected}
      aria-label={`${product.name}, ${formatPrice(product.price)}`}
      style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}
      className={`group relative flex animate-rise flex-col overflow-hidden rounded-[var(--radius-card)] border text-left transition-[border-color,transform,box-shadow] duration-300 ease-[var(--ease-out-soft)] active:scale-[0.985] ${
        selected
          ? 'border-brass shadow-[0_0_0_1px_var(--color-brass),0_18px_40px_-20px_rgba(201,166,107,0.45)]'
          : 'hairline hover:border-white/20'
      }`}
    >
      <ProductImage src={product.image} alt={product.name} className="aspect-[4/5] w-full" />

      {selected && (
        <span className="absolute right-3 top-3 flex size-7 items-center justify-center rounded-full bg-brass text-ink-950">
          <Check className="size-4" strokeWidth={2.5} aria-hidden />
        </span>
      )}
      {wearing && (
        <span className="glass absolute left-3 top-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-brass">
          <Sparkles className="size-3" aria-hidden /> Wearing
        </span>
      )}

      <div className="flex flex-1 flex-col gap-1 bg-ink-900 px-3.5 pb-3.5 pt-3">
        <p className="text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-faint">{categoryLabel}</p>
        <p className="line-clamp-2 text-sm font-semibold leading-snug text-bone">{product.name}</p>
        <p className="mt-auto pt-1 text-sm tabular-nums text-mute">{formatPrice(product.price)}</p>
      </div>
    </button>
  );
}
