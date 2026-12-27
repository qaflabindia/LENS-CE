import { ArrowDownUp, Search, X } from 'lucide-react';
import { TEXT_KINDS, type ArchiveKind, type ArchiveStatus, type Facets } from './privacyApi';

export interface Filters {
  search: string;
  status: ArchiveStatus | '';
  from: string;
  to: string;
  visibility: string;
  reactionType: string;
  hasLink: string;
  hasMedia: string;
  onPost: string;
  autoDeletable: string;
  erasedVia: string;
  sphere: string;
  relevance: string;
  theme: string;
  harm: string;
}

export type Order = 'date-desc' | 'date-asc' | 'harm-desc' | 'harm-asc';

export const NO_FILTERS: Filters = {
  search: '', status: 'ACTIVE', from: '', to: '', visibility: '', reactionType: '',
  hasLink: '', hasMedia: '', onPost: '', autoDeletable: '', erasedVia: '', sphere: '', relevance: '', theme: '', harm: '',
};

/** The harm bands turn into score ranges the server understands. */
export function harmQuery(harm: string): { minHarm?: number; maxHarm?: number; assessed?: string } {
  if (harm === 'HIGH') return { minHarm: 60 };
  if (harm === 'MEDIUM') return { minHarm: 30, maxHarm: 59 };
  if (harm === 'LOW') return { maxHarm: 29 };
  if (harm === 'UNASSESSED') return { assessed: 'false' };
  return {};
}

const VIA_LABEL: Record<string, string> = {
  LINKEDIN_API: 'Deleted on LinkedIn by lixedin',
  MANUAL_CONFIRMED: 'Removed by you on LinkedIn',
  LOCAL_ONLY: 'Forgotten here only',
  FORGET_ALL: 'Forgotten with everything else',
};

const shortUrn = (urn: string) => `Post …${urn.split(':').pop()!.slice(-8)}`;
const activeCount = (f: Filters) =>
  (Object.keys(f) as (keyof Filters)[]).filter(k => k !== 'status' && f[k] !== '').length;

interface Props {
  kind: ArchiveKind;
  facets: Facets | null;
  value: Filters;
  order: Order;
  onChange: (next: Filters) => void;
  onOrder: (order: Order) => void;
}

function Choice({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <label className="pv-field">{label}
      <select className="filter-select" value={value} onChange={e => onChange(e.target.value)}>{children}</select>
    </label>
  );
}

export default function PrivacyFilters({ kind, facets, value, order, onChange, onOrder }: Props) {
  const set = (patch: Partial<Filters>) => onChange({ ...value, ...patch });
  const yearPick = (year: string) => {
    const on = value.from === `${year}-01-01` && value.to === `${year}-12-31`;
    set(on ? { from: '', to: '' } : { from: `${year}-01-01`, to: `${year}-12-31` });
  };
  const extra = activeCount(value);
  const showVia = value.status === 'DELETED' || value.status === '';

  return (
    <div className="pv-filterpanel">
      <div className="pv-filters">
        <div className="search-box"><Search size={14} />
          <input value={value.search} onChange={e => set({ search: e.target.value })} placeholder="Search the text" aria-label="Search text" />
        </div>
        <select className="filter-select" value={value.status} onChange={e => set({ status: e.target.value as ArchiveStatus | '' })} aria-label="Status">
          <option value="ACTIVE">On LinkedIn</option>
          <option value="DELETED">Deleted</option>
          <option value="ERASED">Forgotten here</option>
          <option value="">Everything</option>
        </select>
        <label className="pv-order"><ArrowDownUp size={14} />
          <select className="filter-select" value={order} onChange={e => onOrder(e.target.value as Order)} aria-label="Order">
            <option value="date-desc">Newest first</option>
            <option value="date-asc">Oldest first</option>
            {TEXT_KINDS.includes(kind) && <option value="harm-desc">Highest harm first</option>}
            {TEXT_KINDS.includes(kind) && <option value="harm-asc">Lowest harm first</option>}
          </select>
        </label>
      </div>

      {facets && facets.years.length > 0 && (
        <div className="pv-years" aria-label="Year">
          {facets.years.map(y => (
            <button key={y.value} className={value.from === `${y.value}-01-01` && value.to === `${y.value}-12-31` ? 'on' : ''}
              onClick={() => yearPick(y.value)}>{y.value} <span className="pv-count">{y.count}</span></button>
          ))}
        </div>
      )}

      <div className="pv-filters">
        <label className="pv-field">From <input type="date" value={value.from} max={value.to || undefined} onChange={e => set({ from: e.target.value })} /></label>
        <label className="pv-field">To <input type="date" value={value.to} min={value.from || undefined} onChange={e => set({ to: e.target.value })} /></label>

        {kind === 'POST' && facets && facets.visibility.length > 0 && (
          <Choice label="Visibility" value={value.visibility} onChange={v => set({ visibility: v })}>
            <option value="">Any</option>
            {facets.visibility.map(t => <option key={t.value} value={t.value}>{t.value.replace(/_/g, ' ').toLowerCase()} ({t.count})</option>)}
          </Choice>
        )}
        {kind === 'POST' && facets && (
          <>
            <Choice label="Shared link" value={value.hasLink} onChange={v => set({ hasLink: v })}>
              <option value="">Any</option>
              <option value="true">With a link ({facets.withLink})</option>
              <option value="false">Text only ({facets.total - facets.withLink})</option>
            </Choice>
            <Choice label="Media" value={value.hasMedia} onChange={v => set({ hasMedia: v })}>
              <option value="">Any</option>
              <option value="true">With media ({facets.withMedia})</option>
              <option value="false">No media ({facets.total - facets.withMedia})</option>
            </Choice>
          </>
        )}
        {kind === 'REACTION' && facets && facets.reactionTypes.length > 0 && (
          <Choice label="Reaction" value={value.reactionType} onChange={v => set({ reactionType: v })}>
            <option value="">Any</option>
            {facets.reactionTypes.map(t => <option key={t.value} value={t.value}>{t.value.toLowerCase()} ({t.count})</option>)}
          </Choice>
        )}
        {TEXT_KINDS.includes(kind) && facets && (
          <>
            <Choice label="Harm to you" value={value.harm} onChange={v => set({ harm: v })}>
              <option value="">Any</option>
              <option value="HIGH">High, 60 and up ({facets.assessment.high})</option>
              <option value="MEDIUM">Medium, 30 to 59 ({facets.assessment.medium})</option>
              <option value="LOW">Low, under 30 ({facets.assessment.low})</option>
              <option value="UNASSESSED">Not checked yet</option>
            </Choice>
            <Choice label="Topic" value={value.theme} onChange={v => set({ theme: v })}>
              <option value="">Any</option>
              {facets.themes.map(t => <option key={t.value} value={t.value}>{t.label} ({t.count})</option>)}
              {facets.unclassified > 0 && <option value="none">Other, no clear topic ({facets.unclassified})</option>}
            </Choice>
            <Choice label="Work or personal" value={value.sphere} onChange={v => set({ sphere: v })}>
              <option value="">Any</option>
              <option value="PROFESSIONAL">Professional</option>
              <option value="OUTSIDE_PROFESSIONAL">Outside professional ({facets.assessment.outsideProfessional})</option>
            </Choice>
            <Choice label="Relevance" value={value.relevance} onChange={v => set({ relevance: v })}>
              <option value="">Any</option>
              <option value="RELEVANT">Relevant</option>
              <option value="NOT_RELEVANT">Not relevant ({facets.assessment.notRelevant})</option>
            </Choice>
          </>
        )}
        {kind !== 'POST' && facets && facets.posts.length > 0 && (
          <Choice label={kind === 'COMMENT' ? 'Comments on post' : 'Reactions on post'} value={value.onPost} onChange={v => set({ onPost: v })}>
            <option value="">Any post</option>
            {facets.posts.map(t => <option key={t.value} value={t.value}>{shortUrn(t.value)} ({t.count})</option>)}
          </Choice>
        )}
        {kind !== 'REACTION' && facets && (
          <Choice label="Removal" value={value.autoDeletable} onChange={v => set({ autoDeletable: v })}>
            <option value="">Any</option>
            <option value="true">lixedin can delete ({facets.autoDeletable})</option>
            <option value="false">You finish by hand</option>
          </Choice>
        )}
        {showVia && facets && facets.erasedVia.length > 0 && (
          <Choice label="Deleted how" value={value.erasedVia} onChange={v => set({ erasedVia: v })}>
            <option value="">Any</option>
            {facets.erasedVia.map(t => <option key={t.value} value={t.value}>{VIA_LABEL[t.value] ?? t.value} ({t.count})</option>)}
          </Choice>
        )}
        {extra > 0 && (
          <button className="pv-link" onClick={() => onChange({ ...NO_FILTERS, status: value.status })}><X size={12} /> Clear {extra} filter{extra === 1 ? '' : 's'}</button>
        )}
      </div>
      {facets && facets.undated > 0 && <div className="pv-muted">{facets.undated} item{facets.undated === 1 ? ' has' : 's have'} no date and never match a date filter.</div>}
    </div>
  );
}
