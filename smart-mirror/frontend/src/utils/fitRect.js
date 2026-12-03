/**
 * Where a media item of size `media` lands inside `box` for CSS object-fit
 * `contain` (whole picture visible, letterboxed) or `cover` (fills, cropped).
 * Returns pixel coordinates relative to the box. Pure, used to align overlays
 * (framing guide, body-detection frame) with the visible video.
 *
 * @param {{width:number,height:number}} box
 * @param {{width:number,height:number}} media
 * @param {'contain'|'cover'} [mode]
 */
export function fitRect(box, media, mode = 'contain') {
  const bw = Math.max(0, box?.width || 0);
  const bh = Math.max(0, box?.height || 0);
  const mw = media?.width || 0;
  const mh = media?.height || 0;
  if (!bw || !bh || !mw || !mh) return { x: 0, y: 0, width: bw, height: bh, scale: 1 };

  const scale = mode === 'cover' ? Math.max(bw / mw, bh / mh) : Math.min(bw / mw, bh / mh);
  const width = mw * scale;
  const height = mh * scale;
  return { x: (bw - width) / 2, y: (bh - height) / 2, width, height, scale };
}

/** Fraction of the media that stays visible (1 for contain; <1 when cover crops). */
export function visibleFraction(box, media, mode = 'contain') {
  const r = fitRect(box, media, mode);
  if (!media?.width || !media?.height || !r.width) return 1;
  const visW = Math.min(r.width, box.width) / r.width;
  const visH = Math.min(r.height, box.height) / r.height;
  return visW * visH;
}

export const MIRROR_FITS = ['contain', 'cover'];

/** Read the configured fit (VITE_MIRROR_FIT), defaulting to contain. */
export function resolveMirrorFit(value) {
  const v = String(value ?? '').trim().toLowerCase();
  return MIRROR_FITS.includes(v) ? v : 'contain';
}
