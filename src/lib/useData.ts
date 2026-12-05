import { useCallback, useEffect, useState } from 'react';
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

  const run = useCallback(async (quiet = false) => {
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
    try {
      setData(await load());
      setError(null);
    } catch (e: any) {
      if (!quiet) setError(e?.message || String(e));
    } finally {
      if (!quiet) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    run();
  }, [run]);

  useLiveRefresh(liveTables, () => run(true));

  return { data, error, loading, reload: () => run() };
}
