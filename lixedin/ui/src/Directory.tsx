import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Search, MapPin } from 'lucide-react';
import { searchProfiles, type LixedinProfile, type SearchResponse } from './api';
import { useAuth } from './AuthContext';

function Sculpture() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current!;
    const ctx = node.getContext('2d');
    if (!ctx) return;
    const { sin, cos, PI } = Math;
    const render = (turn: number) => {
      ctx.clearRect(0, 0, node.width, node.height);
      const points = Array.from({ length: 1600 }, (_, i) => {
        const t = (i * PI) / 800;
        const r = 240 + 96 * cos(3 * t);
        const a = 2 * t + 0.47;
        const x = r * cos(a),
          y = r * sin(a),
          z = 148 * sin(3 * t);
        const depth = z * cos(turn) + y * sin(turn);
        const scale = 1550 / (1550 - depth);
        return {
          x: 485 + scale * x,
          y: 415 + scale * (y * cos(turn) - z * sin(turn)),
          depth,
          radius: 51 * scale,
        };
      });
      const segments = points.map((p, i) => ({ p, q: points[(i + 1) % points.length] }));
      for (const { p, q } of segments.sort((a, b) => a.p.depth - b.p.depth)) {
        const angle = Math.atan2(q.y - p.y, q.x - p.x);
        const light = Math.sin(angle + 0.8);
        const radius = p.radius;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(angle);
        const gradient = ctx.createLinearGradient(0, -radius, 0, radius);
        const stops = [88, 33, 16, 42, 80, 98, 68, 32, 18, 9, 22, 65, 96];
        stops.forEach((v, i) => {
          const l = v * (0.82 + p.depth / 1050) + 9 * light;
          gradient.addColorStop(i / 12, 'hsl(' + (192 + 36 * cos(angle) + i * 4) + ' 78% ' + l + '%)');
        });
        ctx.fillStyle = gradient;
        ctx.fillRect(-3, -radius, 8, 2 * radius);
        ctx.restore();
      }
    };
    render(0.36);
    const area = node.parentElement!;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    const move = (event: PointerEvent) => {
      if (motion.matches || event.pointerType !== 'mouse' || frame) return;
      const rect = area.getBoundingClientRect();
      frame = requestAnimationFrame(() => {
        render(0.36 + 0.34 * ((event.clientX - rect.left) / rect.width - 0.5));
        frame = 0;
      });
    };
    area.addEventListener('pointermove', move);
    return () => {
      area.removeEventListener('pointermove', move);
      cancelAnimationFrame(frame);
    };
  }, []);
  return <canvas ref={canvas} width={960} height={860} aria-hidden className="sculpture" />;
}

export function Portrait({ profile }: { profile: LixedinProfile }) {
  const [broken, setBroken] = useState(false);
  const { avatarUrl, displayName } = profile.header;
  return (
    <span className="profile-avatar">
      {avatarUrl && !broken ? (
        <img src={avatarUrl} alt="" onError={() => setBroken(true)} />
      ) : (
        displayName
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((word) => word[0])
          .join('')
          .toUpperCase()
      )}
    </span>
  );
}

const types = [
  'Human',
  'Persona',
  'Company',
  'Project',
  'Newsletter',
  'Job',
  'Service',
  'Product',
  'Brand',
  'Event',
  'Program',
  'Showcase',
];
export function Directory() {
  const { session } = useAuth();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const type = params.get('type') || '';
  const layer = session ? params.get('layer') || '' : '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [result, setResult] = useState<SearchResponse>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setResult(undefined);
    setError(false);
    const timer = setTimeout(
      () =>
        searchProfiles({ q: q.trim().replace(/^@/, ''), type, layer, page, limit: 12 })
          .then((r) => {
            if (current) setResult(r);
          })
          .catch(() => {
            if (current) setError(true);
          }),
      q ? 250 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, type, layer, page, retry, session]);
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: key === 'q' });
  };
  return (
    <main className="page directory">
      <section className="showcase glass-card">
        <Sculpture />
        <div className="intro">
          <span className="eyebrow">LixedIn Exchange</span>
          <h1>
            Meet the people
            <br />
            behind <em>the work.</em>
          </h1>
          <p>Explore professional profiles, discover projects and connect with the people who built them.</p>
          <Link className="btn-hero-primary" to={session ? '/me' : '/sign-up'}>
            {session ? 'Manage my profile' : 'Create a profile'} <ArrowUpRight size={17} />
          </Link>
        </div>
      </section>
      <div className="finder">
        <h2>Directory {result && <small>{result.total}</small>}</h2>
        <label className="search-box">
          <Search size={18} />
          <input
            type="search"
            aria-label="Search directory"
            value={q}
            placeholder="Name, handle or skill"
            onChange={(e) => change('q', e.target.value)}
          />
        </label>
        <select
          className="filter-select"
          value={type}
          aria-label="Profile type"
          onChange={(e) => change('type', e.target.value)}
        >
          <option value="">All profiles</option>
          {types.map((t) => (
            <option key={t} value={t.toUpperCase()}>
              {t}
            </option>
          ))}
        </select>
        {session && (
          <select
            className="filter-select"
            aria-label="Network layer"
            value={layer}
            onChange={(e) => change('layer', e.target.value)}
          >
            <option value="">All layers</option>
            <option value="FIRST">1st · Direct</option>
            <option value="SECOND">2nd · Mutual or shared tenant</option>
            <option value="THIRD">3rd · Open exchange</option>
          </select>
        )}
      </div>
      {error ? (
        <button className="btn-secondary" onClick={() => setRetry(retry + 1)}>
          Directory unavailable · Retry
        </button>
      ) : !result ? (
        <p role="status">Searching…</p>
      ) : !result.data.length ? (
        <p>
          No matches. Try another name or <Link to="/">clear the filters</Link>.
        </p>
      ) : (
        result.data.map((p) => (
          <Link className="listing glass-card" key={p.handle} to={'/' + p.handle}>
            <Portrait profile={p} />
            <div>
              <span className="eyebrow">
                {p.subjectType}
                {session && p.handle !== session.profile.handle && p.network && ' · ' + p.network.label}
              </span>
              <h3>{p.header.displayName}</h3>
              <p>{p.header.headline || '@' + p.handle}</p>
              {p.header.location && (
                <small>
                  <MapPin size={13} /> {p.header.location}
                </small>
              )}
            </div>
            <ArrowUpRight size={22} />
          </Link>
        ))
      )}
      <div className="actions">
        {page > 1 && <button onClick={() => change('page', String(page - 1))}>Previous</button>}
        {result && result.total > page * 12 && (
          <button onClick={() => change('page', String(page + 1))}>Next</button>
        )}
      </div>
    </main>
  );
}
