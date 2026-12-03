import { useEffect, useRef } from 'react';

/**
 * <video> bound to a MediaStream via srcObject (with cleanup).
 * `fit` maps to CSS object-fit; `onVideoSize` reports the stream's real
 * pixel size (it can change mid-stream, e.g. after a camera switch).
 */
export function VideoSurface({
  stream,
  mirrored = false,
  fit = 'cover',
  className = '',
  style,
  onPlaying,
  onVideoSize,
  label,
  decorative = false,
  videoRef,
}) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream ?? null;
    if (stream) el.play().catch(() => {}); // autoplay is allowed: muted + playsInline
    return () => {
      if (el.srcObject === stream) el.srcObject = null;
    };
  }, [stream]);

  const reportSize = (e) => {
    const { videoWidth, videoHeight } = e.currentTarget;
    if (videoWidth && videoHeight) onVideoSize?.({ width: videoWidth, height: videoHeight });
  };

  return (
    <video
      ref={(el) => {
        ref.current = el;
        if (videoRef) videoRef.current = el;
      }}
      muted
      playsInline
      autoPlay
      disablePictureInPicture
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative || undefined}
      tabIndex={-1}
      onPlaying={onPlaying}
      onLoadedMetadata={reportSize}
      onResize={reportSize}
      style={style}
      className={`absolute inset-0 size-full ${fit === 'contain' ? 'object-contain' : 'object-cover'} ${mirrored ? '-scale-x-100' : ''} ${className}`}
    />
  );
}

/**
 * The mirror picture: the whole camera frame (contain) over a blurred, cropped
 * copy of the same stream that fills the empty space. With fit="cover" it is a
 * single cropped video, as before.
 */
export function MirrorVideo({ stream, mirrored = false, fit = 'contain', className = '', ...rest }) {
  return (
    <div className={`absolute inset-0 ${className}`}>
      {fit === 'contain' && (
        <VideoSurface
          stream={stream}
          fit="cover"
          decorative
          // One transform for mirror + overscan so the blur has no hard edges.
          style={{ transform: `scale(${mirrored ? -1.15 : 1.15}, 1.15)`, filter: 'blur(28px) brightness(0.55) saturate(1.1)' }}
        />
      )}
      <VideoSurface stream={stream} mirrored={mirrored} fit={fit} {...rest} />
    </div>
  );
}
