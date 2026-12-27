import { useState } from 'react';
import { carryLayers, resolveLook, type Part } from './look';
import { ThemesTab, TypeTab } from './LookTabs';
import { ArrowUp, ArrowDown, ArrowLeftRight, Undo2, Redo2, Sparkles } from 'lucide-react';
import { modelLabel, type Source } from '../career/source';
import { blocks, choices, templates, palettes, contrast, luminance, type Design } from './templates';
import type { useStudio } from './useStudio';
import './studio.css';

function Swatch({ design }: { design: Design }) {
  const { ink, accent, layout, motif, header } = resolveLook(design).style;
  const dark = ['band', 'split'].includes(header);
  return (
    <svg viewBox="0 0 146 80" aria-hidden="true">
      <rect width="146" height="80" rx="5" fill="white" />
      <rect x="5" y="5" width="136" height="26" fill={dark ? ink : 'white'} rx="3" />
      <g transform={header === 'center' ? 'translate(31 0)' : ''}>
        <rect x="11" y="11" width="64" height="6" fill={dark ? contrast(ink) : ink} />
        <rect x="11" y="21" width="40" height="3" fill={accent} />
      </g>
      {motif !== 'none' && (
        <g transform="translate(121 18)" fill={accent}>
          {motif === 'prism' ? (
            <>
              <path d="M0 -10 10 -5 0 0 -10 -5Z" />
              <path opacity=".6" d="M0 0 10 -5V5L0 10Z" />
              <path opacity=".35" d="M0 0 -10 -5V5L0 10Z" />
            </>
          ) : (
            <>
              <circle r="9" />
              <ellipse rx="15" ry="4" transform="rotate(-30)" stroke={accent} fill="none" />
            </>
          )}
        </g>
      )}
      <g transform={layout === 'left' ? 'translate(47 0)' : ''}>
        {[37, 57].map((y) => (
          <g key={y}>
            <rect x="10" y={y} width="36" height="4" fill={ink} />
            {[7, 11].map((d) => (
              <rect
                key={d}
                x="10"
                y={y + d}
                width={layout === 'single' ? 125 : 78}
                height="2"
                fill={ink}
                opacity=".3"
              />
            ))}
          </g>
        ))}
      </g>
      {layout !== 'single' && (
        <g transform={layout === 'left' ? 'translate(-90 0)' : ''}>
          {[37, 46, 55, 64].map((y) => (
            <rect key={y} x="100" y={y} width="34" height="6" rx="3" fill={accent} />
          ))}
        </g>
      )}
    </svg>
  );
}
const labels = {
  layout: 'Sidebar',
  header: 'Header',
  motif: 'SVG artwork',
  type: 'Typography',
  density: 'Spacing',
  depth: '3D finish',
  badges: 'Skill tags',
  chart: 'Focus chart',
  timeline: 'Experience',
  portrait: 'Photo shape',
};
type Studio = ReturnType<typeof useStudio>;
function Sections({ studio }: { studio: Studio }) {
  const { design: d, update } = studio;
  return (
    <>
      {(['main', 'side'] as const).map((col) => {
        const other = col === 'main' ? 'side' : 'main';
        const list = d[col];
        function shift(i: number, delta: number) {
          const next = [...list];
          next.splice(i + delta, 0, ...next.splice(i, 1));
          update({ ...d, [col]: next });
        }
        return (
          <div key={col}>
            <h3>{col === 'main' ? 'Main column' : d.style.layout === 'single' ? 'Below main' : 'Sidebar'}</h3>
            {list.map((b, i) => (
              <div className="section-row" key={b}>
                <span>{blocks[b]}</span>
                <button aria-label={'Move ' + blocks[b] + ' up'} disabled={!i} onClick={() => shift(i, -1)}>
                  <ArrowUp size={15} />
                </button>
                <button
                  aria-label={'Move ' + blocks[b] + ' down'}
                  disabled={i === list.length - 1}
                  onClick={() => shift(i, 1)}
                >
                  <ArrowDown size={15} />
                </button>
                <button
                  aria-label={'Move ' + blocks[b] + ' to ' + other}
                  disabled={col === 'main' && list.length === 1}
                  onClick={() =>
                    update({ ...d, [col]: list.filter((k) => k !== b), [other]: [...d[other], b] })
                  }
                >
                  <ArrowLeftRight size={15} />
                </button>
              </div>
            ))}
          </div>
        );
      })}
      <small>Empty sections disappear automatically. The double arrow moves a section between groups.</small>
    </>
  );
}
export function DesignPanel({
  studio,
  source,
  tab,
  onTab,
  focus,
  onFocus,
}: {
  studio: Studio;
  source: Source;
  tab: string;
  onTab: (tab: string) => void;
  focus: Part;
  onFocus: (part: Part) => void;
}) {
  const { design: d, assets: a, asset, update, patch, pending } = studio;
  const [instruction, write] = useState('');
  const [fresh, create] = useState(false);
  const [name, rename] = useState('');
  const s = d.style;
  const model = source.model;
  function upload(key: 'logo' | 'photo' | 'template') {
    return (
      <input
        type="file"
        accept={key === 'template' ? '.json' : 'image/png,image/webp,image/jpeg,image/svg+xml'}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void studio.upload(key, file);
        }}
      />
    );
  }
  return (
    <fieldset className="studio" disabled={pending}>
      <div className="section-row">
        <strong>{d.name}</strong>
        <button aria-label="Undo design" disabled={!studio.undo} onClick={studio.undo}>
          <Undo2 size={16} />
        </button>
        <button aria-label="Redo design" disabled={!studio.redo} onClick={studio.redo}>
          <Redo2 size={16} />
        </button>
      </div>
      <div className="career-controls">
        {['Templates', 'Themes', 'Type & colour', 'Style', 'Brand', 'Sections', 'AI design', 'Files'].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => onTab(t)}>
            {t === 'AI design' && <Sparkles size={14} />}
            {t}
          </button>
        ))}
      </div>
      <small role="status">{pending ? 'Preparing your design…' : studio.status}</small>
      {tab === 'Templates' && (
        <div className="swatches">
          {templates.map((t) => (
            <button
              key={t.name}
              aria-pressed={JSON.stringify(carryLayers(t, d)) === JSON.stringify(d)}
              onClick={() => update(carryLayers(t, d))}
            >
              <Swatch design={t} />
              {t.name}
            </button>
          ))}
        </div>
      )}
      {tab === 'Themes' && <ThemesTab studio={studio} />}
      {tab === 'Type & colour' && <TypeTab studio={studio} focus={focus} onFocus={onFocus} />}
      {tab === 'Style' && (
        <>
          <h3>Brand palettes</h3>
          <div className="palettes">
            {palettes.map(({ name, ink, accent }) => (
              <button
                key={name}
                title={name}
                aria-label={name + ' palette'}
                aria-pressed={ink === s.ink && accent === s.accent}
                onClick={() => patch({ ink, accent })}
              >
                <span style={{ background: 'linear-gradient(115deg,' + ink + ' 50%,' + accent + ' 50%)' }} />
              </button>
            ))}
          </div>
          <div className="settings">
            {(['ink', 'accent'] as const).map((k) => (
              <label key={k}>
                {k} · {s[k]}
                <input type="color" value={s[k]} onChange={(e) => patch({ [k]: e.target.value })} />
              </label>
            ))}
            {(Object.keys(choices) as (keyof typeof choices)[]).map((k) => (
              <label key={k}>
                {labels[k]}
                <select
                  value={s[k]}
                  disabled={k === 'motif' && !!a.logo}
                  onChange={(e) => patch({ [k]: e.target.value })}
                >
                  {choices[k].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {a.logo && <small>A brand logo replaces the SVG artwork. Remove the logo to use artwork.</small>}
          {luminance(s.ink) > 0.18 && <small>Body text uses black to stay legible on white paper.</small>}
          {Math.abs(luminance(s.ink) - luminance(s.accent)) < 0.12 && (
            <small>Choose more distinct colours for clearer graphics.</small>
          )}
        </>
      )}
      {tab === 'Brand' && (
        <>
          <small>PNG, JPEG, WebP or SVG up to 5 MB. Images are converted to PNG in this tab.</small>
          {(['photo', 'logo'] as const).map((k) => (
            <div key={k}>
              <label>
                {k === 'photo' ? 'Profile photo' : 'Brand logo'}
                {upload(k)}
              </label>
              {a[k] && (
                <div className="section-row">
                  <img src={a[k]} width="50" alt={k} />
                  <button onClick={() => asset({ [k]: '' })}>Remove {k}</button>
                </div>
              )}
            </div>
          ))}
          <label>
            Certifications · one per line
            <textarea
              value={a.certifications}
              rows={3}
              placeholder="Credential · issuer · year"
              onChange={(e) => asset({ certifications: e.target.value })}
            />
          </label>
          <label>
            Selected work · one per line
            <textarea
              value={a.portfolio}
              rows={3}
              placeholder="Project · outcome · link"
              onChange={(e) => asset({ portfolio: e.target.value })}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={a.privateMode}
              onChange={(e) => asset({ privateMode: e.target.checked })}
            />
            Hide name, contact, photo and logo
          </label>
          <small>Check the rest of your text for identifying details before sharing.</small>
        </>
      )}
      {tab === 'Sections' && <Sections studio={studio} />}
      {tab === 'AI design' && (
        <>
          <label>
            Starting point
            <select value={fresh ? 'new' : 'edit'} onChange={(e) => create(e.target.value === 'new')}>
              <option value="edit">Edit current template</option>
              <option value="new">New design from Aurum</option>
            </select>
          </label>
          <label>
            Describe the look
            <textarea
              rows={5}
              maxLength={700}
              value={instruction}
              onChange={(e) => write(e.target.value)}
              placeholder="Use a navy band, copper accents, raised prisms and lead with experience."
            />
          </label>
          <small>
            {modelLabel(source)}. Sends only your instruction and style settings. Leave personal details out
            of the prompt.
          </small>
          <button
            className="export-link"
            disabled={!model || instruction.trim().length < 2}
            onClick={() => model && studio.request(model.provider + '/' + model.model, instruction, fresh)}
          >
            <Sparkles size={16} />
            {fresh ? 'Create design' : 'Apply design edit'}
          </button>
          <small>
            Try changing the palette, typography, layout, graphics or leading section. Undo restores the
            previous design.
          </small>
        </>
      )}
      {tab === 'Files' && (
        <>
          <label>
            Template name
            <input
              value={name}
              maxLength={60}
              placeholder={d.name}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <button
            onClick={() => {
              studio.download(name);
              rename('');
            }}
          >
            Save template JSON
          </button>
          <label>Import template JSON{upload('template')}</label>
          <small>
            Build a design with Style and Sections, or edit an exported JSON file. Keep version 1 and list
            each section once across main and side. Use six-digit hex colours. Colour and font choices are
            saved too. Only the template name, styles, theme, colour and font choices and section order are
            shared.
          </small>
        </>
      )}
    </fieldset>
  );
}
