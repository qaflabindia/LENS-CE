import { useState } from 'react';
import { recommend } from './forecast';
import type { Chart } from './scene';

/* The switch for the look ahead, and the courses it rests on. */
export default function LookAhead({ sky, ahead, look }: { sky: Chart; ahead: number; look: (years: number) => void }) {
  const [years, set] = useState(5);
  /* Applied on release: each change redraws the whole sky. */
  const commit = () => ahead && look(years);
  return (
    <div className="forecast">
      <label>
        <input type="checkbox" checked={!!ahead} onChange={(e) => look(e.target.checked ? years : 0)} />
        Include career trajectory
      </label>
      {!!ahead && (
        <>
          <label>
            <input
              type="range"
              min={1}
              max={10}
              value={years}
              aria-label="Years ahead"
              onChange={(e) => set(Number(e.target.value))}
              onPointerUp={commit}
              onKeyUp={commit}
            />
            {years} {years === 1 ? 'year' : 'years'} ahead
          </label>
          <small>Faint, dashed objects are a rule-based prediction, not your record or a promise of any outcome.</small>
          <span>Recommended courses from our programme:</span>
          {recommend(sky).map((c) => (
            <a key={c.code} href={c.url} target="_blank" rel="noopener noreferrer" title={c.name}>
              {c.code} · {c.level}
            </a>
          ))}
        </>
      )}
    </div>
  );
}
