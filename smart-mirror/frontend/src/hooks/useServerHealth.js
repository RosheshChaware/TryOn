import { useEffect, useState } from 'react';

/** Polls /api/health and tracks browser online/offline events. */
export function useServerHealth(intervalMs = 15_000) {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
        if (!cancelled) setOnline(res.ok);
      } catch {
        if (!cancelled) setOnline(false);
      }
    };
    check();
    const t = setInterval(check, intervalMs);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', check);
    window.addEventListener('offline', goOffline);
    return () => {
      cancelled = true;
      clearInterval(t);
      window.removeEventListener('online', check);
      window.removeEventListener('offline', goOffline);
    };
  }, [intervalMs]);

  return online;
}
