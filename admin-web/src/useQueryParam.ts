import { useCallback, useEffect, useState } from 'react';

/** One page-address parameter (e.g. ?view=activity), kept in step with Back and Forward. */
export function useQueryParam(name: string): [string | null, (value: string | null) => void] {
  const read = useCallback(() => new URLSearchParams(window.location.search).get(name), [name]);
  const [value, setState] = useState(read);

  useEffect(() => {
    const onPop = () => setState(read());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [read]);

  const set = useCallback(
    (v: string | null) => {
      const q = new URLSearchParams(window.location.search);
      if (v) q.set(name, v);
      else q.delete(name);
      window.history.pushState(null, '', `?${q.toString()}`);
      setState(v);
      // Other hooks reading the address (the filters) pick up the change too.
      window.dispatchEvent(new PopStateEvent('popstate'));
    },
    [name],
  );
  return [value, set];
}
