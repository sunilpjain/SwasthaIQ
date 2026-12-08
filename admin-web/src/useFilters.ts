import { useCallback, useEffect, useState } from 'react';
import { parseFilters, withFilters, type Filters } from './filters';

/** The shared filters, read from and written to the page address (DIG-74). */
export function useFilters(): [Filters, (f: Filters) => void] {
  const [filters, setState] = useState(() => parseFilters(window.location.search, new Date()));

  useEffect(() => {
    const onPop = () => setState(parseFilters(window.location.search, new Date()));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Write a repaired or defaulted range back, so the address always shows what is applied.
  useEffect(() => {
    const search = withFilters(window.location.search, filters);
    if (search !== window.location.search) window.history.replaceState(null, '', search);
  }, [filters]);

  const set = useCallback((f: Filters) => {
    window.history.pushState(null, '', withFilters(window.location.search, f));
    setState(parseFilters(window.location.search, new Date()));
  }, []);

  return [filters, set];
}
