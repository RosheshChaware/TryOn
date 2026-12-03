import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../services/api.js';

const AppConfigContext = createContext(null);

/** Loads public runtime config (/api/config) once at startup. */
export function AppConfigProvider({ children }) {
  const [state, setState] = useState({ config: null, error: null, loading: true });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    api
      .getConfig({ signal: ctrl.signal })
      .then((config) => setState({ config, error: null, loading: false }))
      .catch((error) => error.name !== 'AbortError' && setState({ config: null, error, loading: false }));
    return () => ctrl.abort();
  }, [attempt]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  return <AppConfigContext.Provider value={{ ...state, retry }}>{children}</AppConfigContext.Provider>;
}

export function useAppConfig() {
  const ctx = useContext(AppConfigContext);
  if (!ctx) throw new Error('useAppConfig must be used inside <AppConfigProvider>');
  return ctx;
}
