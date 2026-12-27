import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { api } from './api';

export function useRemote<T>(url: string) {
  const [result, setResult] = useState<{ url: string; data: T; hasMore?: boolean }>();
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = () => setRevision((v) => v + 1);
  useEffect(() => {
    let current = true;
    setError('');
    if (url)
      api
        .get<{ data: T; hasMore?: boolean }>(url)
        .then((r) => {
          if (current) setResult({ ...r.data, url });
        })
        .catch(() => {
          if (current) setError('Could not load this information. Please try again.');
        });
    return () => {
      current = false;
    };
  }, [url, revision]);
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      refresh();
    } catch (e) {
      setError(
        isAxiosError(e) && typeof e.response?.data?.error === 'string'
          ? e.response.data.error
          : 'Could not save your changes.',
      );
    } finally {
      setBusy(false);
    }
  }
  return {
    data: result?.url === url ? result.data : undefined,
    hasMore: result?.url === url && result.hasMore,
    error,
    busy,
    run,
    refresh,
  };
}
