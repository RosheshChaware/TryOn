/**
 * Kiosk hardening for touch screens: no context menu, no pinch/ctrl zoom.
 * Returns a function that removes the listeners (used by tests).
 */
const ZOOM_KEYS = new Set(['+', '=', '-', '_', '0']);

export function installKioskGuards(win = window, doc = document) {
  const prevent = (e) => e.preventDefault();
  const onWheel = (e) => {
    if (e.ctrlKey || e.metaKey) e.preventDefault(); // ctrl+wheel and trackpad pinch
  };
  const onKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && ZOOM_KEYS.has(e.key)) e.preventDefault();
  };
  win.addEventListener('contextmenu', prevent);
  win.addEventListener('wheel', onWheel, { passive: false });
  win.addEventListener('keydown', onKey);
  doc.addEventListener('gesturestart', prevent); // Safari pinch
  return () => {
    win.removeEventListener('contextmenu', prevent);
    win.removeEventListener('wheel', onWheel);
    win.removeEventListener('keydown', onKey);
    doc.removeEventListener('gesturestart', prevent);
  };
}

const TELEMETRY_HOSTS = new Set(['odml.pa.googleapis.com']);

/**
 * Keep the mirror 100% offline/on-device by short-circuiting third-party SDK
 * telemetry endpoints (e.g. MediaPipe Tasks Vision's hardcoded ODML logger)
 * before any external request or CSP error occurs.
 */
export function blockExternalTelemetry(scope = globalThis) {
  const origFetch = scope.fetch;
  if (typeof origFetch !== 'function') return () => {};

  const wrappedFetch = async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input?.url;
    if (rawUrl) {
      try {
        const host = new URL(rawUrl, scope.location?.href ?? 'http://localhost').hostname;
        if (TELEMETRY_HOSTS.has(host)) {
          return typeof Response !== 'undefined'
            ? new Response('', { status: 200 })
            : { ok: true, status: 200, text: async () => '' };
        }
      } catch {
        /* ignore malformed relative URLs and defer to native fetch */
      }
    }
    return origFetch.call(scope, input, init);
  };

  scope.fetch = wrappedFetch;
  return () => {
    if (scope.fetch === wrappedFetch) scope.fetch = origFetch;
  };
}
