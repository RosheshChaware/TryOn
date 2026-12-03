import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api.js';

/** Debounce a changing value. */
function useDebounced(value, ms) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * Categories + products from the backend, with server-side category filter
 * and search. Products are rendered purely from data, so adding items to the
 * catalogue needs no UI change.
 */
export function useCatalogue() {
  const [categories, setCategories] = useState([]);
  const [category, setCategory] = useState(null); // null = all
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const debouncedQuery = useDebounced(query.trim(), 250);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .getCategories({ signal: ctrl.signal })
      .then((r) => setCategories(r.items))
      .catch((e) => e.name !== 'AbortError' && setError(e));
    return () => ctrl.abort();
  }, [reloadKey]);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    api
      .getProducts({ category, q: debouncedQuery || undefined }, { signal: ctrl.signal })
      .then((r) => {
        setProducts(r.items);
        setTotal(r.total);
        setLoading(false);
      })
      .catch((e) => {
        if (e.name === 'AbortError') return;
        setError(e);
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [category, debouncedQuery, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  const resetFilters = useCallback(() => {
    setCategory(null);
    setQuery('');
  }, []);

  return { categories, category, setCategory, query, setQuery, products, total, loading, error, reload, resetFilters };
}
