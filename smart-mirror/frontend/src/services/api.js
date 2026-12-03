/**
 * Thin REST client for the Smart Mirror backend.
 * All calls are same-origin (/api is proxied by Vite in dev, and served by
 * the backend in kiosk production mode).
 */
const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'NETWORK_ERROR' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request(path, { method = 'GET', timeoutMs = 10_000, signal } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Timeout', 'TimeoutError')), timeoutMs);
  const onAbort = () => controller.abort(signal.reason);
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      throw new ApiError(body?.error?.message ?? `Request failed (${res.status})`, {
        status: res.status,
        code: body?.error?.code ?? 'HTTP_ERROR',
      });
    }
    return body;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err?.name === 'AbortError' && signal?.aborted) throw err;
    if (err?.name === 'TimeoutError' || controller.signal.reason?.name === 'TimeoutError') {
      throw new ApiError('The mirror server took too long to respond.', { code: 'TIMEOUT' });
    }
    throw new ApiError('Cannot reach the mirror server.', { code: 'NETWORK_ERROR' });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export const api = {
  getConfig: (opts) => request('/api/config', opts),
  getCategories: (opts) => request('/api/categories', opts),
  getProducts: ({ category, q, limit = 100 } = {}, opts) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (category) params.set('category', category);
    if (q) params.set('q', q);
    return request(`/api/products?${params}`, opts);
  },
};

/** Resolve "/media/..." paths against the API base. */
export const assetUrl = (path) => (path && path.startsWith('/') ? `${API_BASE}${path}` : path);
