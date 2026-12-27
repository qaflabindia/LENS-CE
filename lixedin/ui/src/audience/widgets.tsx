import type { AudienceBucket, AudienceShare } from '../api';

export const compact = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(Math.round(n));

export const compactOrDash = (n: number | null): string => (n === null ? '—' : compact(n));
export const percentOrDash = (n: number | null): string => (n === null ? '—' : `${n}%`);

export function Gauge({ value, label, tone }: { value: number; label: string; tone: 'primary' | 'secondary' }) {
  const radius = 52;
  const arc = Math.PI * 1.5 * radius;
  return (
    <div className="aud-gauge">
      <svg viewBox="0 0 140 140" aria-hidden="true">
        <circle cx="70" cy="70" r={radius} className="aud-gauge-track" strokeDasharray={`${arc} 999`} transform="rotate(135 70 70)" />
        <circle cx="70" cy="70" r={radius} className={`aud-gauge-fill ${tone}`} strokeDasharray={`${(arc * value) / 100} 999`} transform="rotate(135 70 70)" />
      </svg>
      <div className="aud-gauge-value"><strong>{value}</strong><span>{label}</span></div>
    </div>
  );
}

export function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="aud-stat">
      <span className="aud-stat-label">{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}

export function BarList({ rows, suffix = '%', scaleToMax = false, empty }: { rows: AudienceShare[]; suffix?: string; scaleToMax?: boolean; empty?: string }) {
  if (rows.length === 0) return <p className="aud-empty">{empty ?? 'No data yet.'}</p>;
  const max = scaleToMax ? Math.max(...rows.map(r => r.share), 1) : 100;
  return (
    <div className="aud-bars">
      {rows.map(r => (
        <div className="aud-bar-row" key={r.label}>
          <span className="aud-bar-label">{r.label}</span>
          <span className="aud-bar-track"><span className="aud-bar-fill" style={{ width: `${Math.min(100, (r.share / max) * 100)}%` }} /></span>
          <span className="aud-bar-value">{r.share}{suffix}</span>
        </div>
      ))}
    </div>
  );
}

export function BucketBars({ rows, empty }: { rows: AudienceBucket[]; empty: string }) {
  if (rows.length === 0) return <p className="aud-empty">{empty}</p>;
  const max = Math.max(...rows.map(r => r.median), 1);
  return (
    <div className="aud-bars">
      {rows.map(r => (
        <div className={`aud-bar-row${r.early ? ' early' : ''}`} key={r.label}>
          <span className="aud-bar-label">{r.label} · {r.posts} {r.posts === 1 ? 'post' : 'posts'}{r.early ? ' (early)' : ''}</span>
          <span className="aud-bar-track"><span className="aud-bar-fill" style={{ width: `${(r.median / max) * 100}%` }} /></span>
          <span className="aud-bar-value">{r.median}</span>
        </div>
      ))}
    </div>
  );
}
