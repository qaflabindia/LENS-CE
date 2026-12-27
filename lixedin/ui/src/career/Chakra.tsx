import { lazy, Suspense, useState } from 'react';
import { api } from '../api';
import { SourceGate, modelLabel, evidence, PdfInput, type Source } from './source';
import IdealDay, { areas } from './IdealDay';
const Graph = lazy(() => import('./TrajectoryGraph'));
const steps = [
  'Diagnostic',
  'Part I · Career arc',
  'Part II · Strategy',
  'Redline & clean copy',
  'Recruiter critique',
  'Results rewrite',
  'ATS alignment',
  'Three-line summary',
  'Experience rewrite',
];
const questions = [
  [
    'impact',
    'Impact in the past 24–36 months',
    '2–3 examples. Baseline → change → outcome → value → adoption → validation. Example: 6 days → automated checks → 2 days → earlier decisions → 4 teams → audit log.',
  ],
  [
    'governance',
    'Governance & oversight',
    'Committees, policies, approvals or customer reviews. Include dates and responsibilities.',
  ],
  ['writing', 'Thought leadership', 'Articles, talks, whitepapers, planned outlets and frequency.'],
  [
    'credentials',
    'Unused credentials',
    'Degrees or certifications you want to use over the next 12–24 months.',
  ],
  [
    'emphasis',
    'Future emphasis',
    'Name a primary and secondaries. Corporate leadership, entrepreneurship, governance, academia or a portfolio split.',
  ],
  [
    'constraints',
    'Constraints & preferences',
    'Location, travel, company stage, compensation constraints and exclusions.',
  ],
];
export default function Chakra() {
  return <SourceGate render={(source) => <Analysis source={source} />} />;
}
function Analysis({ source }: { source: Source }) {
  const [profile, setProfile] = useState(() => evidence(source));
  const [target, setTarget] = useState('Director / Head of Data Science');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [hours, setHours] = useState([3, 2, 1, 1.5, 0.5]);
  const [include, setInclude] = useState(false);
  const [market, setMarket] = useState(false);
  const [scope, setScope] = useState('');
  const [sources, setSources] = useState('');
  const [omit, setOmit] = useState('');
  const [runs, setRuns] = useState<Record<number, string>>({});
  const [current, setCurrent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cached, setCached] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [history, setHistory] = useState<{ stage: number; createdAt: string; text: string }[]>();
  const [historyBusy, setHistoryBusy] = useState(false);
  const model = source.model;
  const loadHistory = async () => {
    if (history) {
      setHistory(undefined);
      return;
    }
    setHistoryBusy(true);
    try {
      const { data } = await api.get<{ data: NonNullable<typeof history> }>('/api/me/career/reports');
      setHistory(data.data);
    } catch {
      setError('Could not open saved analyses.');
    } finally {
      setHistoryBusy(false);
    }
  };
  const clean = (s: string) =>
    omit
      .split('\n')
      .map((v) => v.trim())
      .filter(Boolean)
      .reduce(
        (t, v) => t.replace(new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[excluded]'),
        s,
      );
  const duration = hours.reduce((a, b) => a + b, 0);
  const invalid =
    profile.trim().length < 20 ||
    profile.length > 16000 ||
    target.trim().length < 2 ||
    !model ||
    (include && (!duration || duration > 24)) ||
    (market && (!scope.trim() || !sources.includes('https://')));
  const reset = () => {
    setRuns({});
    setCurrent(0);
    setError('');
    setCached(false);
  };
  const run = async (stage: number) => {
    setCurrent(stage);
    setError('');
    setCached(false);
    if (runs[stage] || !model) return;
    setBusy(true);
    try {
      const { data } = await api.post<{ data: { text: string; cached: boolean } }>('/api/me/career/stage', {
        confirm: true,
        stage,
        model: model.provider + '/' + model.model,
        evidence: clean(profile),
        target: clean(target),
        answers: {
          ...Object.fromEntries(questions.map(([k]) => [k, clean(answers[k] || '')])),
          idealDay: include ? areas.map((a, i) => a + ' ' + hours[i] + 'h').join(', ') : '',
        },
        market,
        scope: market ? clean(scope) : '',
        sources: market ? clean(sources) : '',
      });
      setCached(data.data.cached);
      setHistory(undefined);
      setRuns((old) => ({ ...old, [stage]: data.data.text }));
    } catch (e) {
      setError(
        (e as { response?: { data?: { error: string } } }).response?.data?.error ||
          'Analysis interrupted. Retry this step.',
      );
    } finally {
      setBusy(false);
    }
  };
  const clear = async () => {
    setBusy(true);
    try {
      await api.delete('/api/me/career/reports');
      reset();
      setDeleting(false);
      setHistory(undefined);
    } catch {
      setError('Unable to clear saved reports.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Suspense fallback={<p>Drawing your career…</p>}>
        <Graph source={source} />
      </Suspense>
      <details className="strategy-drawer">
        <summary>Career strategy &amp; reports</summary>
      <fieldset disabled={busy} onChange={reset}>
        <IdealDay hours={hours} setHours={setHours} />
        <label className="check">
          <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} /> Include
          my ideal day in the analysis
        </label>
        {include && (!duration || duration > 24) ? (
          <p role="alert">Choose more than zero and up to 24 hours.</p>
        ) : null}
        <section className="career-pane">
          <div className="career-kicker">01 / Evidence</div>
          <h2>Review your source</h2>
          <p>
            The graph uses your archive. The analysis uses only the text and answers below. A PDF replaces the
            text for this session.
          </p>
          <PdfInput
            onText={(s) => {
              setProfile(s);
              reset();
            }}
          />
          <label>
            Profile evidence · {profile.length.toLocaleString()} / 16,000 characters
            <textarea rows={7} value={profile} onChange={(e) => setProfile(e.target.value)} />
          </label>
          <button
            onClick={() => {
              setProfile(evidence(source));
              reset();
            }}
          >
            Restore archive text
          </button>
          {profile.length > 16000 && <p role="alert">Shorten the text before analysis.</p>}
          <label>
            Target role
            <input maxLength={120} value={target} onChange={(e) => setTarget(e.target.value)} />
          </label>
          <label>
            Exclude these exact phrases locally, one per line
            <textarea
              rows={2}
              maxLength={500}
              placeholder="Names, clients or sensitive phrases"
              value={omit}
              onChange={(e) => setOmit(e.target.value)}
            />
          </label>
          <small>Check the source for confidential information and spelling variants before starting.</small>
        </section>
        <section className="career-pane">
          <div className="career-kicker">02 / Intake</div>
          <h2>Give the decisions context</h2>
          <p>Blank answers are marked [Unknown]. Changes start a new assessment.</p>
          <div className="career-grid">
            {questions.map(([key, label, hint]) => (
              <label key={key}>
                {label}
                <textarea
                  rows={4}
                  value={answers[key] || ''}
                  placeholder={hint}
                  maxLength={900}
                  onChange={(e) => setAnswers({ ...answers, [key]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={market} onChange={(e) => setMarket(e.target.checked)} /> Allow
            cited market context in Parts I and II
          </label>
          {market && (
            <>
              <label>
                Geographies and sectors
                <input maxLength={160} value={scope} onChange={(e) => setScope(e.target.value)} />
              </label>
              <label>
                Market excerpts and HTTPS source URLs
                <textarea maxLength={1800} value={sources} onChange={(e) => setSources(e.target.value)} />
              </label>
              <small>Only your supplied excerpts are used. No automatic web research.</small>
            </>
          )}
        </section>
      </fieldset>
      <section className="career-pane">
        <div className="career-kicker">03 / Strategy room</div>
        <h2>{steps[current]}</h2>
        <p>
          {modelLabel(source)}. One step at a time, up to 150 seconds each. Three analysis steps, one optional
          redraft and five optional résumé steps. Results are saved privately. Keep a copy of your inputs to
          reopen a matching result.
        </p>
        <div className="career-controls">
          {steps.map((label, i) => {
            const required = [-1, 0, 1, 2, 0, 4, 5, 6, 7][i];
            return (
              <button
                key={label}
                disabled={busy || !!invalid || (required >= 0 && !runs[required])}
                aria-pressed={current === i}
                onClick={() => run(i)}
              >
                {runs[i] ? '✓ ' : i === 0 ? 'Run ' : i <= 2 ? 'Go · ' : 'Start '}
                {label}
              </button>
            );
          })}
        </div>
        {busy && <p role="status">Working on this step…</p>}
        {error && <p role="alert">{error}</p>}
        {runs[current] && (
          <article className="career-analysis">
            <small>
              {cached ? 'Reused saved analysis' : 'AI draft'} · Check against your evidence ·{' '}
              {runs[current].trim().split(/\s+/).length} words
            </small>
            {runs[current].split(/\n+/).map((line, i) => (
              <p key={i} className={line.includes('[Inference]') ? 'inference' : ''}>
                {line}
              </p>
            ))}
            <button
              onClick={() => {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([runs[current]], { type: 'text/plain' }));
                a.download = 'Chakra-' + current + '.txt';
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              }}
            >
              Download this step
            </button>
          </article>
        )}
        {history && (
          <div>
            {!history.length && <p>No saved stages yet.</p>}
            {history.map((entry, i) => (
              <details key={i} className="career-analysis">
                <summary>
                  {steps[entry.stage]} · {new Date(entry.createdAt).toLocaleString()}
                </summary>
                <p>{entry.text}</p>
              </details>
            ))}
          </div>
        )}
        <div className="career-controls">
          <button disabled={busy || historyBusy} onClick={loadHistory}>
            {history ? 'Close history' : 'Recent saved stages'}
          </button>
          {deleting ? (
            <>
              <button disabled={busy} onClick={clear}>
                Confirm deletion of all saved stages
              </button>
              <button onClick={() => setDeleting(false)}>Cancel</button>
            </>
          ) : (
            <button disabled={busy} onClick={() => setDeleting(true)}>
              Delete saved analyses
            </button>
          )}
        </div>
      </section>
      </details>
    </>
  );
}
