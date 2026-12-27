import { useEffect, useRef, useState } from 'react';
import {
  chartColors,
  chartPresets,
  effectiveColor,
  fonts,
  fontKeys,
  parts,
  partKeys,
  ratio,
  resolveLook,
  surfaceFor,
  themeKeys,
  themes,
  type FontKey,
  type Part,
  type TextPart,
} from './look';
import type { useStudio } from './useStudio';

type Studio = ReturnType<typeof useStudio>;

export function ThemesTab({ studio }: { studio: Studio }) {
  const { design: d, theme } = studio;
  return (
    <>
      <div className="swatches themes">
        {themeKeys.map((key) => {
          const t = themes[key];
          return (
            <button key={key} aria-pressed={d.theme === key} title={t.blurb} onClick={() => theme(key)}>
              <svg viewBox="0 0 146 80" aria-hidden="true">
                <rect width="146" height="80" rx="5" fill={t.page} />
                <rect x="0" y="0" width="146" height="6" fill={t.strip[0]} />
                <rect x="10" y="14" width="70" height="7" fill={t.colors.name} />
                <rect x="10" y="26" width="44" height="3" fill={t.colors.headline} />
                <rect x="10" y="40" width="34" height="4" fill={t.colors.heading} />
                <rect x="10" y="49" width="60" height="3" fill={t.colors.title} />
                <rect x="10" y="56" width="108" height="2" fill={t.colors.paragraph} />
                <rect x="10" y="62" width="96" height="2" fill={t.colors.paragraph} />
                <rect x="112" y="40" width="24" height="6" rx="3" fill={t.accent} />
                <rect x="112" y="49" width="24" height="6" rx="3" fill={t.strip[1]} />
              </svg>
              {t.name}
            </button>
          );
        })}
        <button aria-pressed={!d.theme} onClick={() => theme()}>
          No theme
        </button>
      </div>
      <small>
        Themes sit on top of the template and keep its layout. Your own colour and font choices in Type &
        colour still win.
      </small>
    </>
  );
}

function ColorField({ value, onCommit }: { value: string; onCommit: (next: string) => void }) {
  const [draft, setDraft] = useState(value);
  const timer = useRef<number>();
  useEffect(() => setDraft(value), [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <input
      type="color"
      value={draft}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        clearTimeout(timer.current);
        timer.current = window.setTimeout(() => onCommit(next), 300);
      }}
    />
  );
}

export function TypeTab({
  studio,
  focus,
  onFocus,
}: {
  studio: Studio;
  focus: Part;
  onFocus: (part: Part) => void;
}) {
  const { design: d, custom } = studio;
  const { fonts: chosen } = resolveLook(d);
  const own = d.custom ?? {};
  const color = effectiveColor(d, focus);
  const surface = surfaceFor(d, focus);
  const checks: [string, number][] =
    focus === 'background'
      ? [['Paragraph text', ratio(effectiveColor(d, 'paragraph'), color)]]
      : [[parts[focus], ratio(color, surface)]];
  const weak = checks.filter(([, r]) => r < 4.5);
  const edited = !!own.colors?.[focus] || (focus !== 'background' && !!own.fonts?.[focus]);
  function drop(part: Part) {
    const colors = { ...own.colors };
    const fontMap = { ...own.fonts };
    delete colors[part];
    if (part !== 'background') delete fontMap[part];
    custom({ colors, fonts: fontMap });
  }
  return (
    <>
      <small>Click any text in the preview, or choose a part here.</small>
      <div className="career-controls">
        {partKeys.map((p) => (
          <button key={p} aria-pressed={focus === p} onClick={() => onFocus(p)}>
            {parts[p]}
          </button>
        ))}
      </div>
      <div className="settings">
        <label>
          {parts[focus]} colour · {color}
          <ColorField
            key={focus}
            value={color}
            onCommit={(next) => custom({ ...own, colors: { ...own.colors, [focus]: next } })}
          />
        </label>
        {focus !== 'background' && (
          <label>
            {parts[focus]} font
            <select
              value={chosen[focus as TextPart] ?? 'roboto'}
              onChange={(e) =>
                custom({ ...own, fonts: { ...own.fonts, [focus]: e.target.value as FontKey } })
              }
            >
              {fontKeys.map((k) => (
                <option key={k} value={k}>
                  {fonts[k].label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {weak.map(([label, r]) => (
        <small key={label} role="alert">
          {label} contrast is {r.toFixed(1)}:1, below the 4.5:1 needed for easy reading. Pick a darker or
          lighter colour.
        </small>
      ))}
      <div className="career-controls">
        <button disabled={!edited} onClick={() => drop(focus)}>
          Reset {parts[focus].toLowerCase()}
        </button>
        <button disabled={!d.custom} onClick={() => custom({})}>
          Reset all
        </button>
      </div>
      <h3>Focus chart</h3>
      <div className="palettes">
        {Object.entries(chartPresets).map(([key, colors]) => (
          <button
            key={key}
            title={key}
            aria-label={key + ' chart palette'}
            aria-pressed={!!own.chart && own.chart.join() === colors.join()}
            onClick={() => custom({ ...own, chart: [...colors] })}
          >
            <span style={{ background: 'linear-gradient(90deg,' + colors.join(',') + ')' }} />
          </button>
        ))}
      </div>
      <div className="settings">
        {chartColors(d).map((c, i) => (
          <label key={i}>
            Slice {i + 1} · {c}
            <ColorField
              key={c + i}
              value={c}
              onCommit={(next) => custom({ ...own, chart: chartColors(d).map((v, j) => (j === i ? next : v)) })}
            />
          </label>
        ))}
      </div>
      <div className="career-controls">
        <button
          disabled={!own.chart}
          onClick={() => {
            const { chart, ...rest } = own;
            void chart;
            custom(rest);
          }}
        >
          Chart follows theme
        </button>
      </div>
      <small>
        Fonts are system fonts, so exported HTML stays self-contained. Parts you do not change follow the
        theme, or the template if no theme is set.
      </small>
    </>
  );
}
