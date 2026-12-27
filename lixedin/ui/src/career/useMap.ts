import { useState, useEffect, useRef } from 'react';
import { api } from '../api';
import type { Source, Item } from './source';
import { date, type Edge } from './connections';

type Result = { edges: Edge[]; considered: number; total: number };
export function useMap(source: Source, nodes: Item[]) {
  const [maps, save] = useState<Record<string, Result>>({});
  const [busy, setBusy] = useState('');
  const [error, fail] = useState('');
  const current = useRef<AbortController>();
  useEffect(() => () => current.current?.abort(), []);
  const milestones = nodes
    .filter((n) => n.kind !== 'SKILL')
    .sort((a, b) => (date(a) || Infinity) - (date(b) || Infinity));
  const pending = milestones.filter((n) => !maps[n.id]);
  async function analyse(focus?: Item) {
    const model = source.model;
    if (!model || current.current) return;
    const controller = new AbortController();
    current.current = controller;
    fail('');
    const queue = focus ? [focus] : pending.length ? pending : milestones;
    try {
      for (const item of queue) {
        if (controller.signal.aborted) break;
        setBusy(item.id);
        try {
          const response = await api.post<{ data: Result }>(
            '/api/me/career/graph',
            { focus: item.id, confirm: true, model: model.provider + '/' + model.model },
            { signal: controller.signal },
          );
          if (!controller.signal.aborted) save((old) => ({ ...old, [item.id]: response.data.data }));
        } catch {
          if (!controller.signal.aborted) fail(item.id);
          break;
        }
      }
    } finally {
      current.current = undefined;
      setBusy('');
    }
  }
  return {
    maps,
    busy,
    error,
    analyse,
    stop: () => current.current?.abort(),
    total: milestones.length,
    done: milestones.length - pending.length,
  };
}
