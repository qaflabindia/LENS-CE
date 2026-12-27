import { ArrowLeftRight, CheckCircle2, Loader2 } from 'lucide-react';
import type { Compare } from './privacyApi';

const NOUN: Record<string, string> = {
  POST: 'Posts', REPOST: 'Reposts', ARTICLE: 'Articles', MEDIA: 'Media', VOTE: 'Poll votes', COMMENT: 'Comments', REACTION: 'Reactions',
};
const EVENT: Record<string, string> = {
  REMOVED_VIA_LINKEDIN: 'Deleted from LinkedIn by lixedin',
  REMOVED_BY_HAND: 'You removed it on LinkedIn',
  FORGOTTEN_HERE: 'Forgotten here, still on LinkedIn',
  GONE_FROM_EXPORT: 'Missing from your newest export, marked removed',
  EDITED: 'Edited on LinkedIn',
};
const day = (iso: string) => new Date(iso).toLocaleDateString();

interface Props {
  compare: Compare | null;
  busy: boolean;
  onReconcile: () => void;
}

export default function PrivacyCompare({ compare, busy, onReconcile }: Props) {
  if (!compare) return null;
  const rows = Object.entries(compare.kinds);
  if (rows.length === 0) return null;
  const missing = rows.reduce((n, [, r]) => n + r.missing, 0);
  const noExport = rows.some(([, r]) => r.snapshot === null);

  return (
    <section className="panel-card">
      <h4><ArrowLeftRight size={14} /> LinkedIn vs lixedin</h4>
      <p className="pv-muted">
        “LinkedIn” is your newest export, less what you have removed since. “lixedin” is what this page still lists. Your original load{compare.original ? ` (${compare.original.fileName}, ${day(compare.original.at)})` : ''} is never reduced: every change below is recorded on top of it.
      </p>
      <div className={`pv-note ${compare.inSync ? 'ok' : 'warn'}`} role="status">
        {compare.inSync
          ? <><CheckCircle2 size={14} /> lixedin and LinkedIn match. Upload a revised export any time to confirm they still do.</>
          : noExport
            ? 'Upload a LinkedIn export that includes these items to compare them.'
            : `${compare.differences} difference${compare.differences === 1 ? '' : 's'} between LinkedIn and lixedin. Upload a revised export, or resolve them below.`}
      </div>
      <div className="pv-compare-wrap">
        <table className="pv-compare">
          <thead>
            <tr>
              <th>&nbsp;</th><th>Original load</th><th>LinkedIn</th><th>lixedin</th><th>Removed by lixedin</th><th>Removed by hand</th><th>Forgotten here only</th><th>Difference</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([kind, r]) => (
              <tr key={kind}>
                <th scope="row">{NOUN[kind] ?? kind}</th>
                <td>{r.loaded}</td>
                <td>{r.linkedin ?? '–'}</td>
                <td>{r.lixedin}</td>
                <td>{r.removedViaLinkedIn}</td>
                <td>{r.removedByHand}</td>
                <td>{r.forgottenHere}</td>
                <td>
                  {r.snapshot === null ? <span className="pv-muted">no export</span>
                    : r.missing === 0 && r.stillThere === 0 ? <span className="pv-ok">same</span>
                    : <>
                        {r.missing > 0 && <div>{r.missing} listed here, not in your export</div>}
                        {r.stillThere > 0 && <div>{r.stillThere} removed here, still in your export</div>}
                      </>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {missing > 0 && (
        <button className="btn-action" disabled={busy} onClick={onReconcile}>
          {busy ? <Loader2 className="spin" size={14} /> : null} Mark {missing} as removed
        </button>
      )}
      {missing > 0 && <p className="pv-muted">Only do this if you removed them on LinkedIn. If your export is older than your last one, upload the newer one instead.</p>}
      {compare.recent.length > 0 && (
        <details>
          <summary className="pv-muted">Recent changes ({compare.recent.length})</summary>
          <ul className="pv-changes">
            {compare.recent.slice(0, 15).map((e, i) => (
              <li key={i}>{day(e.createdAt)} · {NOUN[e.kind] ?? e.kind} · {EVENT[e.type] ?? e.type}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
