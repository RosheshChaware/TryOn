import { useMemo } from 'react';
import { RefreshCw, Search, SearchX, X } from 'lucide-react';
import { ProductCard } from './ProductCard.jsx';
import { ProductDetail } from './ProductDetail.jsx';
import { Button } from '../ui/Button.jsx';

function SearchField({ value, onChange }) {
  return (
    <label className="relative flex h-12 w-full shrink-0 items-center rounded-2xl border hairline bg-ink-900 focus-within:border-white/25">
      <Search className="pointer-events-none absolute left-4 size-4 text-faint" aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search colour, fabric, style…"
        aria-label="Search products"
        enterKeyHint="search"
        className="size-full rounded-2xl bg-transparent pl-11 pr-11 text-sm text-bone placeholder:text-faint focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-2 flex size-8 items-center justify-center rounded-full text-faint hover:bg-white/5 hover:text-bone"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </label>
  );
}

function SkeletonGrid() {
  return Array.from({ length: 6 }, (_, i) => (
    <div key={i} className="overflow-hidden rounded-[var(--radius-card)] border hairline" aria-hidden>
      <div className="aspect-[4/5] animate-pulse bg-ink-850" />
      <div className="space-y-2 bg-ink-900 p-3.5">
        <div className="h-2 w-1/3 rounded bg-ink-800" />
        <div className="h-3 w-3/4 rounded bg-ink-800" />
        <div className="h-3 w-1/4 rounded bg-ink-800" />
      </div>
    </div>
  ));
}

export function CataloguePanel({ catalogue, selectedProduct, onSelect, onDeselect, activeProductId, tryOnStatus }) {
  const labels = useMemo(() => Object.fromEntries(catalogue.categories.map((c) => [c.slug, c.label])), [catalogue.categories]);
  const heading = catalogue.category ? labels[catalogue.category] : 'The Collection';

  return (
    <section aria-label="Clothing catalogue" className="flex min-h-0 flex-col gap-3">
      <div className="flex items-end justify-between gap-4 px-1">
        <h2 className="font-display text-[2rem] leading-none text-bone">{heading}</h2>
        <p className="pb-1 text-xs tabular-nums text-faint" aria-live="polite">
          {catalogue.loading ? 'Loading…' : `${catalogue.total} ${catalogue.total === 1 ? 'piece' : 'pieces'}`}
        </p>
      </div>

      <SearchField value={catalogue.query} onChange={catalogue.setQuery} />

      {selectedProduct && (
        <ProductDetail
          product={selectedProduct}
          categoryLabel={labels[selectedProduct.category]}
          tryOnStatus={tryOnStatus}
          wearing={activeProductId === selectedProduct.id}
          onClose={onDeselect}
        />
      )}

      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto scrollbar-none px-1 pb-2">
        {catalogue.error ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-mute">{catalogue.error.message}</p>
            <Button icon={RefreshCw} onClick={catalogue.reload}>
              Try again
            </Button>
          </div>
        ) : !catalogue.loading && catalogue.products.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <SearchX className="size-8 text-faint" strokeWidth={1.25} aria-hidden />
            <p className="text-sm text-mute">Nothing matches “{catalogue.query}”.</p>
            <Button onClick={catalogue.resetFilters}>Show everything</Button>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3">
            {catalogue.loading && catalogue.products.length === 0 ? (
              <SkeletonGrid />
            ) : (
              catalogue.products.map((p, i) => (
                <ProductCard
                  key={p.id}
                  index={i}
                  product={p}
                  categoryLabel={labels[p.category]}
                  selected={selectedProduct?.id === p.id}
                  wearing={activeProductId === p.id}
                  onSelect={onSelect}
                />
              ))
            )}
          </div>
        )}
      </div>
    </section>
  );
}
