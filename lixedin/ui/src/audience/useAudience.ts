import { useEffect, useState, useRef, useCallback } from 'react';
import { api, type AudienceReport, type AudiencePerson } from '../api';

export type Benchmarks = { comparedWith: number; rows: Array<{ label: string; percentile: number }> };
export type PeopleFilters = {
  query: string;
  level: string;
  kind: string;
  employer: string;
  cohort: string;
  connectionsOnly: boolean;
  page: number;
  sort: string;
};
export const initialFilters: PeopleFilters = {
  query: '',
  level: '',
  kind: '',
  employer: '',
  cohort: '',
  connectionsOnly: false,
  page: 1,
  sort: 'recent',
};
type Results = { total: number; pages: number; page: number; offset: number; rows: AudiencePerson[] };

export function usePanel<T>(url: string, enabled: boolean) {
  const [data, setData] = useState<T>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [dirty, setDirty] = useState(true);
  const refresh = useCallback(() => {
    setDirty(true);
    setError(false);
  }, []);
  useEffect(() => {
    if (!enabled || !dirty) return;
    const controller = new AbortController();
    const signal = controller.signal;
    setBusy(true);
    void Promise.resolve().then(async () => {
      if (signal.aborted) return;
      try {
        const res = await api.get<{ data: T }>(url, { signal });
        if (!signal.aborted) {
          setData(res.data.data);
          setError(false);
        }
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        if (!signal.aborted) {
          setDirty(false);
          setBusy(false);
        }
      }
    });
    return () => controller.abort();
  }, [url, enabled, dirty]);
  return { data, busy, error, refresh };
}

export function usePeople(r: AudienceReport, filters: PeopleFilters, active: boolean) {
  const cache = useRef(new Map<string, Results>());
  const [result, setResult] = useState<{ key: string; data: Results }>();
  const [failure, setFailure] = useState<{ key: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState(filters.query);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(filters.query), 250);
    return () => clearTimeout(timer);
  }, [filters.query]);
  const key = JSON.stringify({ ...filters, query, revision: r.revision });
  const waiting = query !== filters.query;
  useEffect(() => {
    if (!active || waiting) return;
    const hit = cache.current.get(key);
    if (hit) {
      setResult({ key, data: hit });
      return;
    }
    const controller = new AbortController();
    const signal = controller.signal;
    void Promise.resolve().then(async () => {
      if (signal.aborted) return;
      try {
        const { data } = await api.post<{ data: Results }>('/api/me/audience/people', JSON.parse(key), {
          signal,
        });
        if (signal.aborted) return;
        if (cache.current.size >= 6) cache.current.delete(cache.current.keys().next().value!);
        cache.current.set(key, data.data);
        setResult({ key, data: data.data });
        setFailure(undefined);
      } catch (err) {
        if (signal.aborted) return;
        const stale = (err as { response?: { status: number } }).response?.status === 409;
        setFailure({
          key,
          message: stale ? 'Your audience changed. Refresh the report.' : 'Could not load this page.',
        });
      }
    });
    return () => controller.abort();
  }, [key, active, waiting, retry]);
  return {
    data: !waiting && result?.key === key ? result.data : undefined,
    error: !waiting && failure?.key === key ? failure.message : null,
    retry: () => {
      setFailure(undefined);
      setRetry((v) => v + 1);
    },
  };
}
