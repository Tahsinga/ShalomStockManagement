import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveRefresh } from './live';

/**
 * Runs an async loader, re-running when deps change; exposes reload for after saves.
 * With `liveTables`, it also reloads quietly (no loading state, data stays on screen)
 * whenever one of those tables changes in the database.
 */
export function useData<T>(load: () => Promise<T>, deps: any[] = [], liveTables: string[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Goes up when deps change, so a slow answer for the old deps is ignored.
  const generation = useRef(0);

  const run = useCallback(async (quiet = false) => {
    const g = generation.current;
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
    try {
      const result = await load();
      if (g !== generation.current) return;
      setData(result);
      setError(null);
    } catch (e: any) {
      if (!quiet && g === generation.current) setError(e?.message || String(e));
    } finally {
      if (!quiet && g === generation.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    run();
    return () => {
      generation.current++;
    };
  }, [run]);

  useLiveRefresh(liveTables, () => run(true));

  return { data, error, loading, reload: () => run() };
}
