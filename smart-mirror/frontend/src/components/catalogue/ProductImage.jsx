import { useState } from 'react';
import { Shirt } from 'lucide-react';
import { assetUrl } from '../../services/api.js';

/** Product image with a graceful placeholder for missing / broken images. */
export function ProductImage({ src, alt, className = '' }) {
  const [failed, setFailed] = useState(false);
  const show = src && !failed;

  return (
    <div className={`relative flex items-center justify-center overflow-hidden bg-ink-850 ${className}`}>
      {show ? (
        <img
          src={assetUrl(src)}
          alt={alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
          className="size-full object-contain p-[8%]"
        />
      ) : (
        <div className="flex flex-col items-center gap-2 text-faint" role="img" aria-label={`${alt} (image unavailable)`}>
          <Shirt className="size-8" strokeWidth={1.25} aria-hidden />
          <span className="text-[0.65rem] uppercase tracking-[0.18em]">No image</span>
        </div>
      )}
    </div>
  );
}
