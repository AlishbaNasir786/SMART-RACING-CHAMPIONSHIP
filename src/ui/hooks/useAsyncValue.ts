import { useEffect, useState } from 'react';

/** Ignore stale responses when track/settings change or a view is unmounted. */
export function useAsyncValue<T>(load: () => T | Promise<T>) {
  const [result, setResult] = useState<{ load: typeof load; data: T | null; error: string } | null>(null);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(load).then(data => {
      if (active) setResult({ load, data, error: '' });
    }, error => {
      if (active) setResult({ load, data: null, error: error instanceof Error ? error.message : 'Python request failed.' });
    });
    return () => { active = false; };
  }, [load]);
  return result?.load === load ? { data: result.data, error: result.error, loading: false } : { data: null, error: '', loading: true };
}
