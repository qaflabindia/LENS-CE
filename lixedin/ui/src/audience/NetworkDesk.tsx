import { useState } from 'react';
import { ArrowUpRight, Layers3 } from 'lucide-react';
import type { AudienceReport } from '../api';
import { MarketHistory } from './MarketHistory';
import './desk.css';

const normalize = (name: string) => name.trim().toLowerCase();
const fmt = (v: number) => v.toLocaleString();
type Company = { name: string; count: number };

function Orbit({ companies, onPick }: { companies: Company[]; onPick: (matched: boolean) => void }) {
  const matched = companies.filter((c) => c.count).length;
  const pct = (100 * matched) / companies.length;
  return (
    <section className="desk-pane orbit">
      <header>
        <h3>Company overlap</h3>
        <Layers3 size={17} />
      </header>
      <div className="orbit-figure">
        <svg
          viewBox="-125 -125 250 250"
          role="img"
          aria-label={
            matched + ' of ' + companies.length + ' companies you follow match a connection employer'
          }
        >
          <circle r="76" fill="none" stroke="var(--border)" strokeWidth="6" />
          <circle
            r="76"
            fill="none"
            stroke="var(--citrus)"
            strokeWidth="6"
            pathLength="100"
            strokeDasharray={pct + ' 100'}
            transform="rotate(-90)"
          />
          {companies.map((c, i) => {
            const angle = (2 * Math.PI * (Math.floor(i / 6) * 6 + (i % 6) * 0.25)) / companies.length;
            const radius = 85 + (i % 6) * 6;
            return (
              <circle
                key={i}
                cx={Math.sin(angle) * radius}
                cy={-Math.cos(angle) * radius}
                r={c.count ? 2.2 : 1.65}
                fill={c.count ? 'var(--citrus)' : 'var(--primary)'}
                opacity={c.count ? 1 : 0.28 + (i % 6) * 0.09}
              >
                <title>
                  {c.name} · {c.count}
                </title>
              </circle>
            );
          })}
        </svg>
        <div>
          <strong>
            {pct.toFixed(1)}
            <small>%</small>
          </strong>
          <span>Exact match</span>
        </div>
      </div>
      <div className="orbit-links">
        {[true, false].map((has) => (
          <button key={String(has)} onClick={() => onPick(has)}>
            <i />
            {has ? 'With connections' : 'No exact match'}
            <b>{fmt(has ? matched : companies.length - matched)}</b>
            <ArrowUpRight size={14} />
          </button>
        ))}
      </div>
    </section>
  );
}
function Explorer({
  companies,
  showPeople,
  filter,
  setFilter,
}: {
  companies: Company[];
  showPeople: (name: string) => void;
  filter: string;
  setFilter: (s: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(8);
  const rows = companies.filter(
    (c) => (filter === 'matched' ? c.count : !c.count) && normalize(c.name).includes(normalize(query)),
  );
  return (
    <section className="desk-pane explorer" id="company-explorer">
      <header>
        <h3>Your connections at companies you follow</h3>
        <div className="desk-switch">
          {['matched', 'unmatched'].map((v) => (
            <button
              key={v}
              aria-pressed={filter === v}
              onClick={() => {
                setQuery('');
                setLimit(8);
                setFilter(v);
              }}
            >
              {v === 'matched' ? 'Connected' : 'No match'}
            </button>
          ))}
        </div>
      </header>
      <p className="aud-note">
        Comparing {fmt(companies.length)} distinct company names you follow with employers listed by your
        LinkedIn connections. Spelling differences and missing job details can hide a match.
      </p>
      <div className="aud-controls">
        <input
          type="search"
          aria-label="Find a followed company"
          value={query}
          placeholder="Search followed companies"
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(8);
          }}
        />
        <span>{fmt(rows.length)} companies</span>
      </div>
      <div className="desk-list">
        {rows.slice(0, limit).map((c) =>
          c.count ? (
            <button key={c.name} onClick={() => showPeople(c.name)}>
              <span>{c.name}</span>
              <b>{c.count}</b>
              <ArrowUpRight size={15} />
            </button>
          ) : (
            <div key={c.name}>
              <span>{c.name}</span>
            </div>
          ),
        )}
      </div>
      {rows.length > limit && (
        <button className="aud-tab" onClick={() => setLimit(limit + 24)}>
          Show more
        </button>
      )}
    </section>
  );
}
export function NetworkDesk({
  r,
  showPeople,
}: {
  r: AudienceReport;
  showPeople: (name: string, month?: string) => void;
}) {
  const [filter, setFilter] = useState('matched');
  const [reset, setReset] = useState(0);
  const companies = r.network?.companies ?? [];
  const c = r.coverage;
  const network = r.network;
  const tiles = [
    ['Connections', c.connections, 'Identified profiles'],
    [
      'Invitations received',
      c.invitations,
      network?.outgoing != null ? fmt(network.outgoing) + ' sent' : 'Incoming on LinkedIn',
    ],
    ['Companies followed', network?.companies?.length, 'Distinct names'],
    ['Member follows', network?.activeFollows, 'Accounts you follow'],
  ] as const;
  const groups = r.classifications ?? [];
  const total = (field: 'assessedBy' | 'sphere' | 'relevance', value: string) =>
    groups.filter((g) => g[field] === value).reduce((s, g) => s + g.count, 0);
  const eligible = groups.reduce((s, g) => s + g.count, 0);
  const reviewed = groups.filter((g) => g.assessedBy).reduce((s, g) => s + g.count, 0);
  const relevant = total('relevance', 'RELEVANT');
  const prof = total('sphere', 'PROFESSIONAL');
  return (
    <>
      <div className="desk-tape">
        {tiles.map(([label, value, note]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value == null ? '—' : fmt(value)}</strong>
            <small>{value == null ? 'Import a complete ZIP' : note}</small>
          </div>
        ))}
      </div>
      <div className={'desk-main' + (!companies.length ? ' only' : '')}>
        <MarketHistory rows={c.months} openMonth={(m) => showPeople('', m)} />
        {!!companies.length && (
          <Orbit
            companies={companies}
            onPick={(matched) => {
              setFilter(matched ? 'matched' : 'unmatched');
              setReset((v) => v + 1);
              document.getElementById('company-explorer')?.scrollIntoView({ block: 'start' });
            }}
          />
        )}
      </div>
      {!!companies.length && (
        <Explorer
          key={reset}
          companies={companies}
          showPeople={showPeople}
          filter={filter}
          setFilter={setFilter}
        />
      )}
      {!!eligible && (
        <section className="desk-pane desk-class">
          <header>
            <h3>Your professional focus</h3>
            <span>
              {fmt(reviewed)} of {fmt(eligible)} classified
            </span>
          </header>
          <p className="aud-note">
            Saved assessments of active posts, articles, media and comments with text.{' '}
            {fmt(total('assessedBy', 'RULES'))} rule-based · {fmt(total('assessedBy', 'LLM'))} AI reviews ·{' '}
            {fmt(eligible - reviewed)} unclassified.
          </p>
          {!!reviewed && (
            <div>
              {[
                ['Professional subject', prof],
                ['Relevant to your profile', relevant],
              ].map(([label, n]) => (
                <div key={label}>
                  <span>{label}</span>
                  <b>
                    {fmt(Number(n))} · {((100 * Number(n)) / reviewed).toFixed(1)}%
                  </b>
                  <i>
                    <em style={{ width: (100 * Number(n)) / reviewed + '%' }} />
                  </i>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
