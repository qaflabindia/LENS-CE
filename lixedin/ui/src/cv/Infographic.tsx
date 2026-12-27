import { DesignPanel } from './DesignPanel';
import { useStudio } from './useStudio';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { api } from '../api';
import {
  fromArchive,
  modelLabel,
  PdfInput,
  SourceGate,
  type CV,
  type Source,
  type Role,
} from '../career/source';
import { tailor } from './tailor';
import { renderCV } from './export';
import { partKeys, type Part } from './look';
import './editor.css';
const lines = (s: string) => s.split('\n');
export default function Infographic() {
  return <SourceGate render={(s) => <Editor source={s} />} />;
}
function Editor({ source }: { source: Source }) {
  const [cv, set] = useState(() => fromArchive(source));
  const [jd, job] = useState('');
  const [text, setText] = useState('');
  const [busy, working] = useState(false);
  const [error, fail] = useState('');
  const [reviewed, verify] = useState(true);
  const [markup, preview] = useState('');
  const [mode, show] = useState('Design');
  const [designTab, setDesignTab] = useState('Templates');
  const [focus, setFocus] = useState<Part>('paragraph');
  const scrollY = useRef(0);
  const studio = useStudio();
  const { design, assets } = studio;
  const ready =
    !!cv.name.trim() &&
    !!(
      cv.roles.length ||
      cv.skills.some(Boolean) ||
      cv.education.some(Boolean) ||
      cv.summary.trim() ||
      assets.certifications.trim() ||
      assets.portfolio.trim()
    );
  const prior = useRef<{ input: string; cv: CV }>();
  const frame = useRef<HTMLIFrameElement>(null);
  const { result, hits, gaps, highlights, thin, proof, omitted } = useMemo(() => tailor(cv, jd), [cv, jd]);
  const update = (patch: Partial<CV>) => set((v) => ({ ...v, ...patch }));
  const editRole = (i: number, patch: Partial<Role>) =>
    update({ roles: cv.roles.map((r, j) => (i === j ? { ...r, ...patch } : r)) });
  useEffect(() => {
    let active = true;
    const id = setTimeout(() => {
      renderCV(
        ready
          ? result
          : {
              ...result,
              name: 'Sample · Taylor Lee',
              tagline: 'Product designer',
              summary: 'Example layout for your next application.',
              skills: ['Design', 'Research'],
              roles: [
                {
                  title: 'Design lead',
                  company: 'Example Studio',
                  period: '2022 – Present',
                  bullets: ['Launched a design system across four products.'],
                },
              ],
            },
        highlights,
        false,
        design,
        assets,
        { selected: designTab === 'Type & colour' ? focus : null, scrollY: scrollY.current },
      )
        .then((html) => {
          if (active) preview(html);
        })
        .catch(() => {
          if (active) fail('Could not build the preview. Reload to retry.');
        });
    }, 350);
    return () => {
      active = false;
      clearTimeout(id);
    };
  }, [result, highlights, ready, design, assets, designTab, focus]);
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const data: unknown = event.data;
      if (!data || typeof data !== 'object') return;
      const { type, part, y } = data as { type?: unknown; part?: unknown; y?: unknown };
      if (type === 'lixedin-cv-part' && typeof part === 'string' && partKeys.includes(part as Part)) {
        setFocus(part as Part);
        setDesignTab('Type & colour');
        show('Design');
      } else if (type === 'lixedin-cv-scroll' && typeof y === 'number' && Number.isFinite(y))
        scrollY.current = y;
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);
  const extract = async () => {
    if (!source.model) return;
    if (prior.current?.input === text) {
      set(prior.current.cv);
      verify(false);
      show('Details');
      return;
    }
    working(true);
    fail('');
    try {
      const contact = [
        ...new Set(
          (text.match(/[\w.+-]+@[\w-]+\.[\w.-]+|https?:\/\/\S+|\+?\d[\d ()-]{8,}\d/g) ?? []).filter(
            (v) => v.includes('@') || v.startsWith('http') || v.replace(/\D/g, '').length >= 9,
          ),
        ),
      ].join(' · ');
      const { data } = await api.post<{ data: Omit<CV, 'contact'> }>('/api/me/career/extract', {
        text,
        model: source.model.provider + '/' + source.model.model,
        confirm: true,
      });
      const next = { ...data.data, contact };
      prior.current = { input: text, cv: next };
      set(next);
      verify(false);
      show('Details');
    } catch (e) {
      fail(
        (e as { response?: { data?: { error: string } } }).response?.data?.error ||
          'Could not extract résumé details.',
      );
    } finally {
      working(false);
    }
  };
  const download = async () => {
    const a = document.createElement('a');
    a.download = 'Infographic-CV.html';
    a.href = URL.createObjectURL(
      new Blob([await renderCV(result, highlights, true, design, assets)], {
        type: 'text/html;charset=utf-8',
      }),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const print = async () => {
    const url = URL.createObjectURL(
      new Blob([await renderCV(result, highlights, false, design, assets)], { type: 'text/html' }),
    );
    const win = window.open(url, '_blank');
    if (win) {
      win.opener = null;
      win.addEventListener('load', () => win.document.fonts.ready.then(() => win.print()), { once: true });
    } else fail('Allow a new tab for printing, or download HTML and print it.');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  return (
    <>
      <div className="career-kicker">Private document studio</div>
      <h1>Infographic CV</h1>
      <p>
        Start with your LinkedIn archive, upload a résumé or enter details. Edits stay in this tab. Download
        before leaving.
      </p>
      <div className="cv-layout">
        <div className="career-pane cv-rail">
          <div className="career-controls">
            {['Design', 'Details', 'Experience', 'Job fit', 'PDF'].map((t) => (
              <button key={t} disabled={busy} aria-pressed={t === mode} onClick={() => show(t)}>
                {t}
              </button>
            ))}
          </div>
          <div hidden={mode !== 'Design'}>
            <DesignPanel
              studio={studio}
              source={source}
              tab={designTab}
              onTab={setDesignTab}
              focus={focus}
              onFocus={setFocus}
            />
          </div>
          {mode === 'PDF' && (
            <>
              <PdfInput onText={setText} disabled={busy} />
              <label>
                Résumé text · {text.length} / 20,000
                <textarea disabled={busy} rows={10} value={text} onChange={(e) => setText(e.target.value)} />
              </label>
              <p>
                {modelLabel(source)}. Email, phone and web links are masked before AI extraction. Remove
                sensitive details before continuing.
              </p>
              <button
                disabled={!source.model || busy || text.trim().length < 20 || text.length > 20000}
                onClick={extract}
              >
                {busy ? 'Reading résumé…' : 'Extract and replace draft'}
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  set(fromArchive(source));
                  verify(true);
                  show('Details');
                }}
              >
                Restore archive
              </button>
            </>
          )}
          {mode === 'Details' && (
            <>
              <label>
                Full name
                <input value={cv.name} onChange={(e) => update({ name: e.target.value })} />
              </label>
              <label>
                Professional tagline
                <input value={cv.tagline} onChange={(e) => update({ tagline: e.target.value })} />
              </label>
              <label>
                Contact · email, phone, LinkedIn, website or blog
                <textarea value={cv.contact} rows={2} onChange={(e) => update({ contact: e.target.value })} />
              </label>
              <label>
                Summary
                <textarea value={cv.summary} rows={5} onChange={(e) => update({ summary: e.target.value })} />
              </label>
              {(['skills', 'technologies', 'education'] as const).map((k) => (
                <label key={k}>
                  {k[0].toUpperCase() + k.slice(1)} · one per line
                  <textarea
                    rows={4}
                    value={cv[k].join('\n')}
                    onChange={(e) => update({ [k]: lines(e.target.value) })}
                  />
                </label>
              ))}
            </>
          )}
          {mode === 'Experience' && (
            <>
              <p>
                Latest role first. The preview prioritises up to five achievements per role. Verify every
                result before exporting.
              </p>
              {cv.roles.map((r, i) => (
                <details key={i}>
                  <summary>
                    {r.title || 'New role'} · {r.company}
                  </summary>
                  {(['title', 'company', 'period'] as const).map((field) => (
                    <label key={field}>
                      {field}
                      <input value={r[field]} onChange={(e) => editRole(i, { [field]: e.target.value })} />
                    </label>
                  ))}
                  <label>
                    Achievements · one per line
                    <textarea
                      rows={8}
                      value={r.bullets.join('\n')}
                      onChange={(e) => editRole(i, { bullets: lines(e.target.value) })}
                    />
                  </label>
                  <button
                    disabled={!i}
                    onClick={() => {
                      const roles = [...cv.roles];
                      roles.splice(i, 1);
                      roles.splice(i - 1, 0, r);
                      update({ roles });
                    }}
                  >
                    Move up
                  </button>
                  <button onClick={() => update({ roles: cv.roles.filter((_, j) => i !== j) })}>
                    Remove role
                  </button>
                </details>
              ))}
              <button
                onClick={() =>
                  update({ roles: [...cv.roles, { title: '', company: '', period: '', bullets: [] }] })
                }
              >
                Add role
              </button>
            </>
          )}
          {mode === 'Job fit' && (
            <>
              <label>
                Job description (optional)
                <textarea
                  rows={9}
                  maxLength={20000}
                  value={jd}
                  onChange={(e) => job(e.target.value)}
                  placeholder="Paste responsibilities and requirements…"
                />
              </label>
              <small>
                Runs in your browser. The preview selects relevant summary sentences and prioritises matching
                skills and achievements. The job description stays out of the export.
              </small>
              {jd.trim() && (
                <>
                  <h3>Terms in your draft</h3>
                  <p className="cv-matches">{hits.join(' · ') || 'No direct matches yet.'}</p>
                  <h3>Where you demonstrate it</h3>
                  {proof
                    .filter((p) => p.role)
                    .slice(0, 6)
                    .map((p) => (
                      <p key={p.term}>
                        <strong>{p.term}</strong> · {p.role}
                      </p>
                    ))}
                  {proof.some((p) => !p.role) && (
                    <p>
                      Consider adding a specific result for{' '}
                      {proof
                        .filter((p) => !p.role)
                        .map((p) => p.term)
                        .join(', ')}
                      . These terms have no matching achievement in the preview.
                    </p>
                  )}
                  {omitted.length > 0 && <p role="alert">Only in the longer draft · {omitted.join(', ')}</p>}
                  <h3>Check for missing evidence</h3>
                  <p>{gaps.join(' · ') || 'No unmatched terms in this shortlist.'}</p>
                  <small>
                    Literal keyword check. Review related terms and qualifications yourself. Only add
                    experience you can substantiate.
                  </small>
                </>
              )}
              <h3>Evidence check</h3>
              <p>
                {thin} roles have fewer than three achievements. {highlights.length} measurable outcomes
                highlighted.
              </p>
              <button onClick={() => show('Experience')}>Review achievements</button>
            </>
          )}
          {!reviewed && (
            <label className="check">
              <input type="checkbox" onChange={() => verify(true)} /> I checked the AI draft against my
              résumé, including dates, figures and credentials.
            </label>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="cv-preview">
          <div className="career-controls">
            <button onClick={() => show('Job fit')}>
              {jd.trim() ? hits.length + ' matching terms' : 'Add job description'}
            </button>
            <button disabled={!ready || !reviewed} className="export-link" onClick={download}>
              <Download size={16} />
              Download HTML
            </button>
            <button disabled={!ready || !reviewed} onClick={print}>
              <Printer size={16} />
              Print / PDF
            </button>
          </div>
          {!ready && <p>Sample preview · Enter your name and résumé details to export.</p>}
          {assets.privateMode && <small>Identity fields hidden in preview and exports</small>}
          {markup ? (
            <iframe ref={frame} sandbox="allow-scripts" title="Infographic CV preview" srcDoc={markup} />
          ) : (
            <p>Preparing preview…</p>
          )}
        </div>
      </div>
    </>
  );
}
