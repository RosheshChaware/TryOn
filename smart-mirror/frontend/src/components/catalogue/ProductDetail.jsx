import { Box, X } from 'lucide-react';
import { ProductImage } from './ProductImage.jsx';
import { Spinner } from '../ui/Spinner.jsx';
import { formatPrice } from '../../utils/format.js';
import { TRYON_STATUS } from '../../services/tryon/status.js';

function TryOnLine({ tryOnStatus, wearing }) {
  if (tryOnStatus === TRYON_STATUS.UNAVAILABLE) {
    return <p className="text-xs text-faint">3D try-on unavailable — WebGL is disabled on this display.</p>;
  }
  if (wearing && tryOnStatus === TRYON_STATUS.ACTIVE) {
    return (
      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-brass">
        <Box className="size-3.5" aria-hidden /> Showing 3D garment on the mirror
      </p>
    );
  }
  if (wearing && tryOnStatus === TRYON_STATUS.LOADING) {
    return (
      <p className="inline-flex items-center gap-2 text-xs text-mute">
        <Spinner className="size-3.5" /> Loading 3D garment…
      </p>
    );
  }
  return null;
}

export function ProductDetail({ product, categoryLabel, tryOnStatus, wearing, onClose }) {
  return (
    <section
      aria-label="Selected garment"
      key={product.id}
      className="flex animate-fade-in gap-4 rounded-[var(--radius-card)] border hairline bg-ink-900 p-3"
    >
      <ProductImage src={product.image} alt={product.name} className="aspect-[4/5] w-24 shrink-0 rounded-xl" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-0.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-faint">{categoryLabel}</p>
            <h3 className="font-display text-2xl leading-tight text-bone">{product.name}</h3>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <p className="text-lg font-semibold tabular-nums text-bone">{formatPrice(product.price)}</p>
            <button
              type="button"
              onClick={onClose}
              aria-label="Deselect garment"
              className="-mr-1 flex size-9 items-center justify-center rounded-full text-faint hover:bg-white/5 hover:text-bone"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </div>
        {product.description && <p className="line-clamp-2 text-xs leading-relaxed text-mute">{product.description}</p>}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {product.colors.map((c) => (
            <span key={c} className="rounded-full border hairline px-2.5 py-0.5 text-[0.68rem] text-mute">
              {c}
            </span>
          ))}
          {product.sizes.length > 0 && <span className="mx-1 h-3 w-px bg-white/10" aria-hidden />}
          {product.sizes.map((s) => (
            <span key={s} className="min-w-7 rounded-md bg-ink-800 px-1.5 py-0.5 text-center text-[0.68rem] font-semibold text-mute">
              {s}
            </span>
          ))}
        </div>
        <div className="mt-auto pt-1">
          <TryOnLine tryOnStatus={tryOnStatus} wearing={wearing} />
        </div>
      </div>
    </section>
  );
}
