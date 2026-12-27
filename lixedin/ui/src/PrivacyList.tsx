import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCheck, EyeOff, Loader2, ScanSearch, Trash2, Undo2 } from 'lucide-react';
import PrivacyRow from './PrivacyRow';
import PrivacyFilters, { NO_FILTERS, harmQuery, type Filters, type Order } from './PrivacyFilters';
import {
  TEXT_KINDS, eraseItems, getFacets, listArchiveItems, markDeleted, markNotDeleted, runAiReview, selectableIds,
  type ArchiveItem, type ArchiveKind, type ArchiveStatus, type Facets, type ItemQuery,
} from './privacyApi';

const TABS: { kind: ArchiveKind; label: string; noun: string }[] = [
  { kind: 'POST', label: 'Posts', noun: 'post' },
  { kind: 'REPOST', label: 'Reposts', noun: 'repost' },
  { kind: 'ARTICLE', label: 'Articles', noun: 'article' },
  { kind: 'MEDIA', label: 'Media', noun: 'media item' },
  { kind: 'VOTE', label: 'Poll votes', noun: 'poll vote' },
  { kind: 'COMMENT', label: 'Comments', noun: 'comment' },
  { kind: 'REACTION', label: 'Reactions', noun: 'reaction' },
];
const CHUNK = 20;

const VIA: Record<string, string> = {
  LOCAL_ONLY: 'Forgotten here only, still on LinkedIn',
  FORGET_ALL: 'Forgotten here, check LinkedIn separately',
};

const dayStart = (v: string) => (v ? new Date(`${v}T00:00:00`).toISOString() : undefined);
const dayEnd = (v: string) => (v ? new Date(`${v}T23:59:59.999`).toISOString() : undefined);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : 'undated');
const label = (i: ArchiveItem) =>
  i.status === 'ERASED' ? VIA[i.erasedVia ?? ''] ?? 'Erased'
    : i.kind === 'VOTE' ? `Voted: ${i.text ?? '(no option)'}`
    : i.text ?? (i.kind === 'REACTION' ? `${i.data?.type ?? 'Reaction'} on a post`
      : i.kind === 'REPOST' ? 'Reposted a post'
      : i.kind === 'MEDIA' ? `Uploaded ${i.data?.mediaKind ?? 'media'}`
      : '(no text)');

interface Props {
  counts: Record<string, Partial<Record<ArchiveStatus, number>>>;
  linkedInConnected: boolean;
  onChanged: () => void;
  ai: { provider: string; model: string; local: boolean } | null;
  refreshKey: number;
  jump: { kind: ArchiveKind; filter: Partial<Filters>; n: number } | null;
  onFlip: (kind: ArchiveKind, from: 'ACTIVE' | 'DELETED', to: 'ACTIVE' | 'DELETED') => void;
}

export default function PrivacyList({ counts, linkedInConnected, onChanged, ai, refreshKey, jump, onFlip }: Props) {
  const [kind, setKind] = useState<ArchiveKind>('POST');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [facets, setFacets] = useState<Facets | null>(null);
  const [order, setOrder] = useState<Order>('date-desc');
  const [by, sort] = order.split('-') as ['date' | 'harm', 'asc' | 'desc'];
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: ArchiveItem[]; total: number } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<'LINKEDIN' | 'LOCAL' | 'AI' | 'DONE' | 'UNDO' | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const request = useRef(0);
  const top = useRef<HTMLDivElement>(null);
  const pending = useRef<Partial<Filters> | null>(null);

  const query = useMemo<ItemQuery>(() => {
    const { search, status, from, to, harm, ...rest } = filters;
    return { ...rest, ...harmQuery(harm), kind, status: status || undefined, search: search.trim() || undefined, from: dayStart(from), to: dayEnd(to) };
  }, [kind, filters]);

  const loadFacets = useCallback(() => {
    if (kind === 'PROFILE' || kind === 'POSITION' || kind === 'EDUCATION' || kind === 'SKILL') return;
    getFacets(kind, filters.status).then(setFacets).catch(() => setFacets(null));
  }, [kind, filters.status]);
  useEffect(() => { setFacets(null); setFilters({ ...NO_FILTERS, ...(pending.current ?? {}) }); pending.current = null; }, [kind]);
  useEffect(() => { loadFacets(); }, [loadFacets]);
  useEffect(() => {
    if (!jump) return;
    setOrder('harm-desc');
    if (jump.kind === kind) setFilters({ ...NO_FILTERS, ...jump.filter });
    else { pending.current = jump.filter; setKind(jump.kind); }
    top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [jump]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(() => {
    const mine = ++request.current;
    listArchiveItems({ ...query, page, sort, by })
      .then(r => { if (mine === request.current) setData(r); })
      .catch(() => { if (mine === request.current) setMessage('Could not load your items.'); });
  }, [query, page, sort, by]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  useEffect(() => { setData(null); setPicked(new Set()); setConfirming(null); setPage(1); }, [query, order]);

  useEffect(() => { if (refreshKey > 0) { load(); loadFacets(); } }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = data?.items ?? [];
  const selectable = rows.filter(r => r.status !== 'ERASED');
  const pickedRows = rows.filter(r => picked.has(r.id));
  const showUnmark = filters.status === 'DELETED' || pickedRows.some(r => r.status === 'DELETED');
  const showMark = filters.status !== 'DELETED' && (picked.size > pickedRows.length || pickedRows.some(r => r.status !== 'DELETED'));
  const pageAllPicked = selectable.length > 0 && selectable.every(r => picked.has(r.id));
  const noun = TABS.find(t => t.kind === kind)!.noun;
  const busy = progress !== null;
  const pageCount = data ? Math.max(1, Math.ceil(data.total / 25)) : 1;

  const toggle = (id: string) => setPicked(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const togglePage = () => setPicked(prev => {
    const next = new Set(prev);
    for (const r of selectable) if (pageAllPicked) next.delete(r.id); else next.add(r.id);
    return next;
  });
  const pickAllMatching = async () => {
    const { ids, truncated } = await selectableIds(query);
    setPicked(new Set(ids));
    if (truncated) setMessage(`Selected the first ${ids.length}. Run this again for the rest.`);
  };

  const remove = async (mode: 'LINKEDIN' | 'LOCAL') => {
    const ids = [...picked];
    setConfirming(null);
    setMessage(null);
    setProgress({ done: 0, total: ids.length });
    let deleted = 0;
    let failed = 0;
    try {
      for (let i = 0; i < ids.length; i += CHUNK) {
        const { results } = await eraseItems(ids.slice(i, i + CHUNK), mode);
        failed += results.filter(r => r.outcome === 'FAILED').length;
        deleted += results.filter(r => r.outcome !== 'FAILED').length;
        setProgress({ done: Math.min(i + CHUNK, ids.length), total: ids.length });
      }
      const lead = mode === 'LOCAL' ? `${deleted} forgotten here.` : `${deleted} deleted on LinkedIn.`;
      setMessage(!failed ? lead : `${lead} LinkedIn would not let lixedin delete ${failed}${linkedInConnected ? '' : ' (LinkedIn is not connected)'}. Delete those on LinkedIn yourself, then use “Mark deleted”.`);
    } catch {
      setMessage(`Stopped after ${deleted + failed} of ${ids.length}. Nothing was lost: select again to continue.`);
    } finally {
      setProgress(null);
      setPicked(new Set());
      load();
      loadFacets();
      onChanged();
    }
  };

  const bulk = async (action: (ids: string[]) => Promise<number>, done: (n: number) => string) => {
    const ids = [...picked];
    setConfirming(null);
    setMessage(null);
    setProgress({ done: 0, total: ids.length });
    let n = 0;
    try {
      for (let i = 0; i < ids.length; i += 500) {
        n += await action(ids.slice(i, i + 500));
        setProgress({ done: Math.min(i + 500, ids.length), total: ids.length });
      }
      setMessage(done(n));
    } catch {
      setMessage(`Stopped after ${n} of ${ids.length}. Select again to continue.`);
    } finally {
      setProgress(null);
      setPicked(new Set());
      load();
      loadFacets();
      onChanged();
    }
  };
  const markSelectedDeleted = () => bulk(async ids => (await markDeleted(ids)).deleted, n => `${n} marked deleted. Filter by “Deleted” to check them on LinkedIn.`);
  const markSelectedNotDeleted = () => bulk(async ids => (await markNotDeleted(ids)).restored, n => `${n} put back under “On LinkedIn”.`);

  const flip = async (id: string, to: 'DELETED' | 'ACTIVE') => {
    const before = data;
    const leaves = filters.status !== '' && filters.status !== to;
    setMessage(null);
    setData(d => d && {
      ...d,
      total: leaves ? d.total - 1 : d.total,
      items: leaves
        ? d.items.filter(i => i.id !== id)
        : d.items.map(i => (i.id === id
          ? { ...i, status: to, erasedVia: to === 'DELETED' ? 'MANUAL_CONFIRMED' : null, erasedAt: to === 'DELETED' ? new Date().toISOString() : null }
          : i)),
    });
    const from = to === 'DELETED' ? 'ACTIVE' : 'DELETED';
    onFlip(kind, from, to);
    try {
      if (to === 'DELETED') await markDeleted([id]); else await markNotDeleted([id]);
    } catch {
      setData(before);
      onFlip(kind, to, from);
      setMessage('Could not reach lixedin. Nothing was changed.');
    }
    onChanged();
    loadFacets();
  };
  const markOne = (id: string) => flip(id, 'DELETED');
  const unmarkOne = (id: string) => flip(id, 'ACTIVE');

  const removeOne = async (id: string) => {
    setMessage(null);
    try {
      const { results } = await eraseItems([id], 'LINKEDIN');
      const result = results[0];
      setMessage(result?.outcome === 'DELETED'
        ? 'Deleted on LinkedIn. It is listed under “Deleted”.'
        : `${result?.note ?? 'LinkedIn would not delete it.'} Delete it on LinkedIn yourself, then use “Mark deleted”.`);
    } catch {
      setMessage('Could not reach lixedin. Nothing was changed.');
    }
    load();
    loadFacets();
    onChanged();
  };

  const reviewWithAi = async () => {
    if (!ai) return;
    const ids = [...picked];
    setConfirming(null);
    setMessage(null);
    setProgress({ done: 0, total: ids.length });
    let runId: string | undefined;
    let scored = 0;
    let skipped = 0;
    try {
      for (let i = 0; i < ids.length; i += 45) {
        const r = await runAiReview(ids.slice(i, i + 45), ai.provider, runId);
        runId = r.runId;
        scored += r.assessed;
        skipped += r.skipped;
        setProgress({ done: Math.min(i + 45, ids.length), total: ids.length });
      }
      setMessage(`Reviewed ${scored} item${scored === 1 ? '' : 's'}.${skipped ? ` ${skipped} could not be scored (no text, or the AI skipped them).` : ''}`);
    } catch (err) {
      const detail = (err as { response?: { data?: { error?: string } } }).response?.data?.error;
      setMessage(`Stopped after ${scored} of ${ids.length}${detail ? `: ${detail}` : ''}. Scores already saved are kept.`);
    } finally {
      setProgress(null);
      setPicked(new Set());
      load();
      loadFacets();
      onChanged();
    }
  };

  return (
    <div className="pv-list" ref={top}>
      <div className="pv-tabs" role="tablist">
        {TABS.map(t => {
          const c = counts[t.kind] ?? {};
          return (
            <button key={t.kind} role="tab" aria-selected={kind === t.kind} className={kind === t.kind ? 'active' : ''}
              onClick={() => setKind(t.kind)}>
              {t.label} <span className="pv-count">{c.ACTIVE ?? 0}</span>
            </button>
          );
        })}
      </div>

      <PrivacyFilters kind={kind} facets={facets} value={filters} order={order} onChange={setFilters} onOrder={setOrder} />

      {message && <div className="pv-note" role="status">{message}</div>}

      {!data && <div className="loading-container"><Loader2 className="spin" size={18} /> Loading</div>}
      {data && rows.length === 0 && <p className="pv-muted">Nothing matches. Change the filters, or upload your LinkedIn data.</p>}

      {selectable.length > 0 && (
        <div className="pv-selectbar">
          <label><input type="checkbox" checked={pageAllPicked} onChange={togglePage} aria-label="Select this page" /> Select this page</label>
          {pageAllPicked && data && data.total > selectable.length && picked.size < data.total && (
            <button className="pv-link" onClick={() => void pickAllMatching()}>Select all {data.total} that match</button>
          )}
          {picked.size > 0 && <button className="pv-link" onClick={() => setPicked(new Set())}>Clear</button>}
        </div>
      )}

      {rows.map(item => (
        <PrivacyRow key={item.id} item={item} text={label(item)} noun={noun} picked={picked.has(item.id)} disabled={busy}
          linkedInConnected={linkedInConnected} onToggle={() => toggle(item.id)} onDelete={removeOne} onMarkDeleted={markOne} onUnmark={unmarkOne}
          onEdited={(id, text) => setData(d => d && { ...d, items: d.items.map(i => (i.id === id ? { ...i, text } : i)) })} />
      ))}

      {pageCount > 1 && (
        <div className="pv-pager">
          <button className="btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pageCount} · {data?.total} items</span>
          <button className="btn-secondary" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}

      {busy && (
        <div className="pv-bar" role="progressbar" aria-valuenow={progress.done} aria-valuemax={progress.total}>
          <div style={{ width: `${(progress.done / progress.total) * 100}%` }} />
          <span>Working: {progress.done} of {progress.total}</span>
        </div>
      )}

      {picked.size > 0 && !busy && (
        <div className="pv-actionbar">
          {confirming ? (
            <>
              <span>
                {confirming === 'AI' && ai
                  ? `Send the text of ${picked.size} selected item${picked.size === 1 ? '' : 's'} to ${ai.provider} (${ai.model}) for review? ${ai.local ? 'This model runs on your own machine, so nothing leaves it.' : 'It leaves this server. Emails, phone numbers and links are masked first, and your provider’s own terms apply.'} Items without text are skipped.`
                  : confirming === 'DONE'
                  ? `Mark ${picked.size} as deleted? They stay listed under “Deleted” with their link so you can check them. Only do this for items you have really deleted on LinkedIn.`
                  : confirming === 'UNDO'
                  ? `Put ${picked.size} back under “On LinkedIn”?`
                  : confirming === 'LINKEDIN'
                  ? `Delete ${picked.size} from LinkedIn, one after another? ${linkedInConnected ? 'Anything LinkedIn refuses stays on LinkedIn with the reason.' : 'LinkedIn is not connected, so nothing will be deleted. Delete them on LinkedIn yourself and use “Mark deleted”.'}`
                  : `Forget ${picked.size} here only? They stay on LinkedIn.`}
              </span>
              <button className={`btn-action ${confirming === 'AI' || confirming === 'DONE' || confirming === 'UNDO' ? '' : 'pv-danger'}`} onClick={() => void (confirming === 'AI' ? reviewWithAi() : confirming === 'DONE' ? markSelectedDeleted() : confirming === 'UNDO' ? markSelectedNotDeleted() : remove(confirming))}>{confirming === 'AI' ? <ScanSearch size={14} /> : confirming === 'DONE' || confirming === 'UNDO' ? <CheckCheck size={14} /> : <Trash2 size={14} />} {confirming === 'AI' ? 'Yes, review' : confirming === 'DONE' ? 'Yes, they are deleted' : confirming === 'UNDO' ? 'Yes, put back' : 'Yes, remove'}</button>
              <button className="btn-secondary" onClick={() => setConfirming(null)}>Cancel</button>
            </>
          ) : (
            <>
              <strong>{picked.size} selected</strong>
              {showUnmark && (
                <button className="btn-secondary" onClick={() => setConfirming('UNDO')} title="You marked these deleted by mistake"><Undo2 size={14} /> Unmark</button>
              )}
              {showMark && (
                <>
                  <button className="btn-action" onClick={() => setConfirming('DONE')} title="You deleted these on LinkedIn yourself"><CheckCheck size={14} /> Mark {picked.size > 1 ? `${picked.size} ` : ''}deleted</button>
                  {linkedInConnected && <button className="btn-action pv-danger" onClick={() => setConfirming('LINKEDIN')}><Trash2 size={14} /> Delete {picked.size > 1 ? `${picked.size} items` : 'item'} on LinkedIn</button>}
                  {ai && TEXT_KINDS.includes(kind) && (
                    <button className="btn-secondary" onClick={() => setConfirming('AI')} title="Ask an AI model to score these for harm, topic and relevance"><ScanSearch size={14} /> Review with AI</button>
                  )}
                </>
              )}
              <button className="btn-secondary" onClick={() => setConfirming('LOCAL')} title="Wipes lixedin's copy. It stays on LinkedIn."><EyeOff size={14} /> Forget here only</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
