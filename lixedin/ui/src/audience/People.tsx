import type { AudienceReport } from '../api';
import { usePeople, type PeopleFilters } from './useAudience';
const count = (n: number) => n.toLocaleString();
export function People({
  r,
  filters,
  setFilters,
  active,
}: {
  r: AudienceReport;
  filters: PeopleFilters;
  setFilters: (f: PeopleFilters) => void;
  active: boolean;
}) {
  const { cohort, employer, query, level, kind, sort } = filters;
  const change = (patch: Partial<PeopleFilters>) => setFilters({ ...filters, page: 1, ...patch });
  const setPage = (page: number) => change({ page });
  const { data, error, retry } = usePeople(r, filters, active);
  const { rows = [], page: current = 1, pages = 1, offset = 0, total = 0 } = data ?? {};
  const pager = (
    <div className="aud-controls">
      <span>
        {rows.length ? offset + 1 : 0}–{Math.min(offset + rows.length, total)} of {count(total)}
      </span>
      <button className="aud-tab" disabled={current === 1} onClick={() => setPage(current - 1)}>
        Previous
      </button>
      <select value={current} aria-label="Page" onChange={(e) => setPage(Number(e.target.value))}>
        {Array.from({ length: pages }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1} / {pages}
          </option>
        ))}
      </select>
      <button className="aud-tab" disabled={current === pages} onClick={() => setPage(current + 1)}>
        Next
      </button>
    </div>
  );
  return (
    <section className="aud-card">
      <div className="aud-controls">
        <input
          type="search"
          maxLength={150}
          value={query}
          aria-label="Find people"
          placeholder="Name, title or company"
          onChange={(e) => change({ query: e.target.value })}
        />
        <select aria-label="Seniority" value={level} onChange={(e) => change({ level: e.target.value })}>
          <option value="">All seniorities</option>
          {r.levels.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <select aria-label="Event" value={kind} onChange={(e) => change({ kind: e.target.value })}>
          <option value="">All events</option>
          {r.kinds.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <select aria-label="Sort people" value={sort} onChange={(e) => change({ sort: e.target.value })}>
          <option value="recent">Most recent</option>
          <option value="name">Name</option>
          <option value="count">Most events</option>
        </select>
      </div>
      {cohort && (
        <button
          className="aud-tab"
          onClick={() => {
            change({ cohort: '' });
          }}
        >
          Connected {cohort} ×
        </button>
      )}
      {employer && (
        <button
          className="aud-tab"
          onClick={() => {
            change({ employer: '', connectionsOnly: false });
          }}
        >
          {employer} ×
        </button>
      )}
      {error ? (
        <p role="alert">
          {error}{' '}
          <button className="aud-tab" onClick={retry}>
            Retry
          </button>
        </p>
      ) : !data ? (
        <p role="status" className="aud-note">
          Finding people…
        </p>
      ) : (
        pager
      )}
      {rows.map((p, i) => (
        <article className="aud-person" key={offset + i}>
          <div>
            <strong>{p.name}</strong>
            <span>{[p.headline || p.company, p.industry, p.country].filter(Boolean).join(' · ')}</span>
            <p className="aud-note">
              {p.sources.map((s) => (s === 'LINKEDIN' ? 'LinkedIn' : 'LixedIn')).join(' + ')} ·{' '}
              {p.categories.join(', ')} · {new Date(p.lastActivity).toLocaleDateString()}
            </p>
          </div>
          <div className="aud-person-meta">
            <span className="aud-pill">{p.seniority}</span>
            <span>
              {p.interactions} {p.interactions === 1 ? 'event' : 'events'}
            </span>
          </div>
        </article>
      ))}
      {data && !rows.length && <p className="aud-note">No matching people.</p>}
      {pages > 1 && pager}
    </section>
  );
}
