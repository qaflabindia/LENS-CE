import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ExternalLink, Link2, Loader2, RefreshCw, ShieldCheck, Unlink, Upload } from 'lucide-react';
import PrivacyList from './PrivacyList';
import type { Filters } from './PrivacyFilters';
import PrivacyHealth from './PrivacyHealth';
import PrivacyCompare from './PrivacyCompare';
import {
  applySync, disconnectLinkedIn, forgetEverything, getPrivacySummary, previewSync,
  startLinkedInConnect, uploadArchive,
  ACTIVITY_KINDS, getCompare, getHealth, reconcileMissing, runQuickCheck, type ArchiveKind, type Compare, type Health, type ImportResult, type PrivacySummary, type SyncPreview,
} from './privacyApi';

const EXPORT_URL = 'https://www.linkedin.com/mypreferences/d/download-my-data';
const SECTION_LABEL: Record<string, string> = { EXPERIENCE: 'Experience', EDUCATION: 'Education', SKILLS: 'Skills' };
const NOUN: Record<string, string> = {
  POST: 'posts', REPOST: 'reposts', ARTICLE: 'articles', MEDIA: 'media items', VOTE: 'poll votes', COMMENT: 'comments', REACTION: 'reactions', POSITION: 'positions',
  EDUCATION: 'education entries', SKILL: 'skills', PROFILE: 'profile',
};

const sum = (c: Partial<Record<string, number>> | undefined, ...keys: string[]) => keys.reduce((n, k) => n + (c?.[k] ?? 0), 0);

function describe(results: ImportResult[]): string {
  const added: Record<string, number> = {};
  let known = 0;
  let skipped = 0;
  const warnings = new Set<string>();
  for (const r of results) {
    for (const [k, n] of Object.entries(r.added)) added[k] = (added[k] ?? 0) + n;
    known += r.alreadyKnown;
    skipped += r.skippedErased;
    r.warnings.forEach(w => warnings.add(w));
  }
  const list = Object.entries(added).map(([k, n]) => `${n} ${NOUN[k] ?? k}`).join(', ') || 'nothing new';
  const extra = [known && `${known} already known`, skipped && `${skipped} skipped because you erased them earlier`].filter(Boolean);
  return `Imported ${list}${extra.length ? ` (${extra.join(', ')})` : ''}.${warnings.size ? ` ${[...warnings].join('; ')}.` : ''}`;
}

export default function PrivacyDashboard() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [summary, setSummary] = useState<PrivacySummary | null>(null);
  const bump = (kind: ArchiveKind, from: 'ACTIVE' | 'DELETED', to: 'ACTIVE' | 'DELETED') => setSummary(s => s && {
    ...s,
    kinds: { ...s.kinds, [kind]: { ...s.kinds[kind], [from]: Math.max(0, (s.kinds[kind]?.[from] ?? 0) - 1), [to]: (s.kinds[kind]?.[to] ?? 0) + 1 } },
  });
  const [sync, setSync] = useState<SyncPreview | null>(null);
  const [overwrite, setOverwrite] = useState<string[]>([]);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const [jump, setJump] = useState<{ kind: ArchiveKind; filter: Partial<Filters>; n: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [clearText, setClearText] = useState(true);
  const [health, setHealth] = useState<Health | null>(null);
  const [version, setVersion] = useState(0);
  const [gone, setGone] = useState<number | null>(null);
  const [compare, setCompare] = useState<Compare | null>(null);

  const refresh = useCallback(() => {
    getPrivacySummary().then(setSummary).catch(() => setNotice({ tone: 'warn', text: 'Could not load your privacy summary.' }));
    previewSync().then(setSync).catch(() => setSync(null));
    getHealth().then(setHealth).catch(() => setHealth(null));
    getCompare().then(setCompare).catch(() => setCompare(null));
  }, []);
  useEffect(refresh, [refresh]);

  const guard = async (name: string, action: () => Promise<string | void>) => {
    setBusy(name);
    setNotice(null);
    try {
      const text = await action();
      if (text) setNotice({ tone: 'ok', text });
      refresh();
    } catch (err) {
      const message = (err as { response?: { data?: { error?: string } } }).response?.data?.error;
      setNotice({ tone: 'warn', text: message ?? 'That did not work.' });
    } finally { setBusy(null); }
  };

  const reconcileNow = () => guard('reconcile', async () => {
    const { deleted } = await reconcileMissing();
    setGone(null);
    setVersion(v => v + 1);
    return `Marked ${deleted} item${deleted === 1 ? '' : 's'} as deleted.`;
  });

  const onFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = [...files];
    void guard('upload', async () => {
      const results: ImportResult[] = [];
      for (const file of picked) results.push(await uploadArchive(file));
      if (fileRef.current) fileRef.current.value = '';
      const last = results[results.length - 1];
      setGone(last ? Object.values(last.gone ?? {}).reduce((a, b) => a + b, 0) || null : null);
      setVersion(v => v + 1);
      return describe(results);
    });
  };

  const kinds = summary?.kinds ?? {};
  const hasData = Object.keys(kinds).length > 0;
  const deletedCount = ACTIVITY_KINDS.reduce((n, k) => n + sum(kinds[k], 'DELETED'), 0);
  const pendingSync = sync ? Object.values(sync.sections).reduce((n, s) => n + s.add.length, 0) : 0;
  const textChanges = sync ? Object.entries(sync.text).filter(([, t]) => t.action === 'fill' || t.action === 'differs') : [];
  const linked = summary?.linkedIn;

  return (
    <div className="pv">
      <div className="pv-head">
        <div>
          <h1>Privacy dashboard</h1>
          <p className="pv-muted">Everything you have posted on LinkedIn, in one place. Delete what you want gone on LinkedIn, then mark it deleted here. Filter by “Deleted” to open each one and check.</p>
        </div>
        <div className="pv-conn">
          {linked?.connected ? (
            <>
              <span><Link2 size={14} /> LinkedIn linked as {linked.name}</span>
              <button className="btn-secondary" onClick={() => guard('disconnect', async () => { await disconnectLinkedIn(); return 'LinkedIn disconnected.'; })}><Unlink size={14} /> Disconnect</button>
            </>
          ) : (
            <>
              <span>LinkedIn not linked: delete on LinkedIn yourself, then mark it deleted here</span>
              <button className="btn-secondary" onClick={() => guard('connect', async () => { window.open((await startLinkedInConnect()).url, '_blank', 'noopener'); })}><Link2 size={14} /> Link LinkedIn</button>
            </>
          )}
        </div>
      </div>

      {notice && <div className={`pv-note ${notice.tone}`} role="status">{notice.text}</div>}

      {gone !== null && (
        <div className="pv-note warn" role="status">
          {gone} item{gone === 1 ? ' that lixedin still lists is' : 's that lixedin still lists are'} not in the export you just uploaded.
          If you removed {gone === 1 ? 'it' : 'them'} on LinkedIn, mark {gone === 1 ? 'it' : 'them'} as deleted here. If this export is older than your last one, leave them.{' '}
          <button className="btn-action" disabled={busy === 'reconcile'} onClick={() => void reconcileNow()}>Mark as deleted</button>{' '}
          <button className="btn-secondary" onClick={() => setGone(null)}>Leave them</button>
        </div>
      )}

      <div className="pv-stats">
        {ACTIVITY_KINDS.map(k => (
          <div key={k} className="pv-stat"><strong>{sum(kinds[k], 'ACTIVE')}</strong><span>{NOUN[k]} on LinkedIn</span></div>
        ))}
        <div className="pv-stat"><strong>{deletedCount}</strong><span>deleted</span></div>
      </div>

      <section className="panel-card">
        <h4><Upload size={14} /> {hasData ? 'Add a newer export' : 'Start with your LinkedIn data'}</h4>
        {!hasData && (
          <ol className="pv-steps">
            <li>Open <a href={EXPORT_URL} target="_blank" rel="noreferrer noopener">LinkedIn → Settings → Data privacy → Get a copy of your data <ExternalLink size={11} /></a>.</li>
            <li>Request the full archive. LinkedIn may split it into parts and email a link for each; the link works for 72 hours.</li>
            <li>Download every ZIP to your computer and upload them all here (you can pick several at once).</li>
          </ol>
        )}
        <input ref={fileRef} type="file" multiple accept=".zip,application/zip" hidden onChange={e => onFiles(e.target.files)} />
        <button className="btn-action" disabled={busy === 'upload'} onClick={() => fileRef.current?.click()}>
          {busy === 'upload' ? <Loader2 className="spin" size={14} /> : <Upload size={14} />} Upload LinkedIn ZIP files
        </button>
        <p className="pv-muted">
          Read in memory and never saved. Only posts, comments, reactions and profile entries are kept; messages and connections are ignored.
          {summary?.lastImport && <> Last import: {summary.lastImport.fileName}, {new Date(summary.lastImport.createdAt).toLocaleString()}.</>}
        </p>
      </section>

      {hasData && sync && (pendingSync > 0 || textChanges.length > 0) && (
        <section className="panel-card">
          <h4><RefreshCw size={14} /> Bring your lixedin profile up to date</h4>
          {Object.entries(sync.sections).filter(([, s]) => s.add.length > 0).map(([name, s]) => (
            <div key={name} className="pv-meta">{SECTION_LABEL[name]}: {s.add.length} to add ({s.alreadyPresent} already there)</div>
          ))}
          {textChanges.map(([field, t]) => (
            <div key={field} className="pv-meta">
              {field}: {t.action === 'fill' ? 'will be filled in' : (
                <label><input type="checkbox" checked={overwrite.includes(field)}
                  onChange={e => setOverwrite(o => (e.target.checked ? [...o, field] : o.filter(f => f !== field)))} /> replace your text with LinkedIn’s</label>
              )}
            </div>
          ))}
          <button className="btn-action" disabled={busy === 'sync'} onClick={() => guard('sync', async () => {
            const r = await applySync(overwrite);
            return `Added ${r.addedEntries} entries${r.updatedFields.length ? ` and updated ${r.updatedFields.join(', ')}` : ''}.`;
          })}><RefreshCw size={14} /> Update my profile</button>
        </section>
      )}

      <PrivacyCompare compare={compare} busy={busy === 'reconcile'} onReconcile={() => void reconcileNow()} />

      <PrivacyHealth health={health} busy={busy === 'quick'} onQuickCheck={() => void guard('quick', async () => {
        const { assessed } = await runQuickCheck();
        setVersion(v => v + 1);
        refresh();
        return `Quick check done: ${assessed} items scored.`;
      })} onShow={(kind, filter) => setJump(j => ({ kind, filter, n: (j?.n ?? 0) + 1 }))} />

      <section className="panel-card">
        <h4><ShieldCheck size={14} /> Posts, comments and reactions</h4>
        {hasData
          ? <PrivacyList counts={kinds} linkedInConnected={Boolean(linked?.connected)} onChanged={refresh} ai={health?.ai ?? null} refreshKey={version} jump={jump} onFlip={bump} />
          : <p className="pv-muted">Upload your LinkedIn data above and everything you have posted appears here.</p>}
      </section>

      <section className="panel-card pv-danger-zone">
        <h4><AlertTriangle size={14} /> Forget everything</h4>
        <p>
          Wipes everything lixedin holds from your LinkedIn data, including entries copied onto your public profile. Only an unreadable hash stays, so uploading the same ZIP again brings nothing back.
        </p>
        <p className="pv-muted">
          This does not delete anything on LinkedIn, and it cannot make LinkedIn, search engines or other people forget copies they already hold. For that, use LinkedIn’s <a href="https://www.linkedin.com/help/linkedin/ask/TS-RDMLP" target="_blank" rel="noreferrer noopener">data request form</a> and Google’s <a href="https://support.google.com/websearch/troubleshooter/3111061" target="_blank" rel="noreferrer noopener">removal tool</a>.
        </p>
        <label className="pv-meta"><input type="checkbox" checked={clearText} onChange={e => setClearText(e.target.checked)} /> Also clear the headline, summary and location that came from LinkedIn</label>
        <input className="me-edit-input" placeholder="Type FORGET to confirm" value={confirmText} onChange={e => setConfirmText(e.target.value)} />
        <button className="btn-action pv-danger" disabled={confirmText !== 'FORGET' || busy === 'forget'}
          onClick={() => guard('forget', async () => {
            const r = await forgetEverything(clearText);
            setConfirmText('');
            return `Forgotten: ${r.itemsErased} items and ${r.portalEntriesRemoved} profile entries.`;
          })}>Forget everything</button>
      </section>
      <p className="pv-muted"><Link to="/me">Back to my profile</Link></p>
    </div>
  );
}
