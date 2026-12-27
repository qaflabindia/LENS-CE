import { useState } from 'react';
import type { AudienceReport } from '../api';
type Month = AudienceReport['coverage']['months'][number];
const series = {
  connections: 'Connections',
  invitations: 'Invitations',
  posts: 'Posts',
  articles: 'Articles',
  reposts: 'Reposts',
  responses: 'Responses',
};
type Key = keyof typeof series;
const label = (key: string) =>
  new Date(key + '-01T00:00:00Z').toLocaleDateString('en-US', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  });
function timeline(rows: Month[]) {
  const data = new Map(rows.map((row) => [row.month, row]));
  const start = Date.parse(rows[0].month + '-01T00:00:00Z');
  const end = Date.parse(rows[rows.length - 1].month + '-01T00:00:00Z');
  const filled: Month[] = [];
  for (let d = new Date(start); d.getTime() <= end; d.setUTCMonth(d.getUTCMonth() + 1)) {
    const month = d.toISOString().slice(0, 7);
    filled.push(
      data.get(month) ?? {
        month,
        posts: 0,
        reposts: 0,
        articles: 0,
        invitations: 0,
        responses: 0,
        connections: 0,
      },
    );
  }
  return filled;
}
export function MarketHistory({ rows, openMonth }: { rows: Month[]; openMonth: (month: string) => void }) {
  const [period, setPeriod] = useState(24);
  const [key, setKey] = useState<Key>('connections');
  const [compare, setCompare] = useState<Key>('posts');
  const [focus, setFocus] = useState<number | null>(null);
  if (!rows.length) return <p className="aud-note">Import a LinkedIn ZIP to plot your history.</p>;
  const data = timeline(rows).slice(-period);
  const n = data.length;
  const max = Math.max(4, ...data.flatMap((r) => [r[key], r[compare]]));
  const step = 10 ** Math.floor(Math.log10(max / 4));
  const top = Math.ceil((max / 4 / step) * 2) * step * 2;
  const x = (i: number) => (1000 * (i + 0.5)) / n;
  const y = (value: number) => 220 - (220 * value) / top;
  const path = data.map((r, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(r[key])).join(' ');
  const index = focus == null ? n - 1 : Math.min(focus, n - 1);
  const cursor = data[index];
  const peak = data.reduce((a, b) => (a[key] > b[key] ? a : b));
  const picker = (name: string, value: Key, onChange: (k: Key) => void) => (
    <select aria-label={name} value={value} onChange={(e) => onChange(e.target.value as Key)}>
      {Object.entries(series).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  );
  return (
    <section className="desk-pane desk-history">
      <header>
        <h3>Network & publishing</h3>
        <div className="desk-switch">
          {[12, 24, 0].map((m) => (
            <button
              key={m}
              aria-pressed={period === m}
              onClick={() => {
                setPeriod(m);
                setFocus(null);
              }}
            >
              {m ? m + 'M' : 'All'}
            </button>
          ))}
        </div>
      </header>
      <div className="desk-legend">
        <label>
          {picker('Activity type', key, (k) => {
            if (k === compare) setCompare(key);
            setKey(k);
          })}
          <b>{cursor[key].toLocaleString()}</b>
        </label>
        <label>
          {picker('Compare activity', compare, (k) => {
            if (k === key) setKey(compare);
            setCompare(k);
          })}
          <b>{cursor[compare].toLocaleString()}</b>
        </label>
        <time>{label(cursor.month)}</time>
      </div>
      <div className="desk-plot">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="desk-line" style={{ bottom: i * 25 + '%' }}>
            <span>{(i * top) / 4}</span>
          </div>
        ))}
        <svg viewBox="0 0 1000 220" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="marketFill" x2="0" y2="1">
              <stop stopColor="var(--primary)" stopOpacity=".32" />
              <stop offset="1" stopColor="var(--primary)" stopOpacity=".015" />
            </linearGradient>
            <linearGradient id="marketBars" x2="0" y2="1">
              <stop stopColor="var(--citrus)" />
              <stop offset="1" stopColor="var(--citrus)" stopOpacity=".18" />
            </linearGradient>
          </defs>
          {data.map((r, i) => (
            <rect
              key={r.month}
              x={x(i) - 285 / n}
              width={570 / n}
              y={y(r[compare])}
              height={220 - y(r[compare])}
              rx="2"
              fill="url(#marketBars)"
              opacity={index === i ? 1 : 0.68}
            />
          ))}
          <path d={path + ' L' + x(n - 1) + ' 220 H' + x(0) + ' Z'} fill="url(#marketFill)" />
          <path
            d={path}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="2.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="desk-cross" style={{ left: x(index) / 10 + '%' }}>
          <i style={{ top: y(cursor[key]) / 2.2 + '%' }} />
        </div>
        <input
          type="range"
          aria-label="Inspect month"
          aria-valuetext={
            label(cursor.month) +
            ' ' +
            cursor[key] +
            ' ' +
            series[key] +
            ', ' +
            cursor[compare] +
            ' ' +
            series[compare]
          }
          min="0"
          max={n - 1}
          value={index}
          onChange={(e) => setFocus(+e.target.value)}
          onPointerMove={(e) => {
            if (e.pointerType === 'mouse') {
              const box = e.currentTarget.getBoundingClientRect();
              setFocus(Math.min(n - 1, Math.max(0, Math.floor((n * (e.clientX - box.left)) / box.width))));
            }
          }}
        />
      </div>
      <div className="desk-axis">
        {data.map((r, i) =>
          i % Math.ceil(n / 4) === 0 ? (
            <span style={{ left: (100 * i) / n + '%' }} key={r.month}>
              {label(r.month)}
            </span>
          ) : null,
        )}
      </div>
      <footer>
        {peak[key] ? (
          <>
            Peak {series[key].toLowerCase()}{' '}
            <b>
              {peak[key].toLocaleString()} · {label(peak.month)}
            </b>
          </>
        ) : (
          'No records in this series'
        )}{' '}
        {cursor.connections > 0 && (
          <button className="desk-drill" onClick={() => openMonth(cursor.month)}>
            View {cursor.connections} connections · {label(cursor.month)} ↗
          </button>
        )}
        <span>Monthly · UTC · Latest month may be partial</span>
      </footer>
    </section>
  );
}
