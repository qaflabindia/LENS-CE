import { useState, useEffect } from 'react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { Navigate } from 'react-router-dom';
import './career.css';
export type Item = { id: string; kind: string; fields: Record<string, string>; description?: string };
export type Source = {
  items: Item[];
  model: { provider: string; model: string; local: boolean } | null;
  name: string;
  relevance?: Relevance | null;
};
export type Relevance = { model: string; skills: Record<string, { roles: string[]; reason: string }> };
export type Role = { title: string; company: string; period: string; bullets: string[] };
export type CV = {
  name: string;
  tagline: string;
  summary: string;
  roles: Role[];
  skills: string[];
  technologies: string[];
  education: string[];
  contact: string;
};
const parts = (...xs: string[]) => xs.filter(Boolean).join(' · ');
export const period = (f: Record<string, string>) => [f.startDate, f.endDate].filter(Boolean).join(' – ');
export function describe({ fields: f }: Item) {
  return parts(
    f.title || f.degree || f.name || f.headline,
    f.company || f.school || f.publisher,
    period(f) || f.publishedAt,
  );
}
export function time(s: string) {
  const year = s?.match(/\b(?:19|20)\d\d\b/)?.[0];
  if (!year) return 0;
  return (
    Number(year) +
    Math.max(
      0,
      'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(s.slice(0, 3).toLowerCase()),
    ) /
      12
  );
}
export function fromArchive(source: Source): CV {
  const by = (kind: string) =>
    source.items
      .filter((i) => i.kind === kind)
      .sort((a, b) => time(b.fields.startDate) - time(a.fields.startDate));
  const profile = by('PROFILE')[0];
  const roles = by('POSITION').map(({ fields: f, description }) => ({
    title: f.title,
    company: f.company,
    period: period(f),
    bullets: (description ?? '')
      .split(/\n+|[•▪]|(?<=[.!?])\s+/)
      .map((x) => x.trim().replace(/^[-–]\s+/, ''))
      .filter(Boolean),
  }));
  const skills = by('SKILL')
    .map((i) => i.fields.name)
    .filter(Boolean);
  const tech =
    /\b(aws|azure|docker|kubernetes|python|java|javascript|react|sql|postgresql|excel|c\+\+|tensorflow|pytorch|cloud|tableau|power bi|linux|hadoop|spark|git|sap|oracle|gcp|typescript|llm|rpa)\b/i;
  return {
    name: [profile?.fields.firstName, profile?.fields.lastName].filter(Boolean).join(' ') || source.name,
    tagline: profile?.fields.headline || roles[0]?.title || '',
    summary: profile?.description || '',
    roles,
    skills: skills.filter((s) => !tech.test(s)),
    technologies: skills.filter((s) => tech.test(s)),
    education: by('EDUCATION').map(describe),
    contact: '',
  };
}
export function evidence(source: Source) {
  const cv = fromArchive(source);
  return [
    cv.tagline,
    cv.summary.slice(0, 850),
    ...cv.roles.map((r) => parts(r.title, r.company, r.period, r.bullets.join(' ').slice(0, 500))),
    ...cv.education,
    ...source.items.filter((i) => ['PROJECT', 'PUBLICATION'].includes(i.kind)).map(describe),
    cv.skills.concat(cv.technologies).join(', '),
  ]
    .filter(Boolean)
    .join('\n');
}
type SourceProps = { render: (source: Source) => React.ReactNode };
export function SourceGate({ render }: SourceProps) {
  const { session } = useAuth();
  if (!session) return <Navigate to={'/sign-in?next=' + encodeURIComponent(location.pathname)} replace />;
  return <LoadSource key={session.profile.id} render={render} />;
}
function LoadSource({ render }: SourceProps) {
  const { session } = useAuth();
  const [source, setSource] = useState<Source>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    setError(false);
    Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      try {
        const r = await api.get<{ data: Source }>('/api/me/career/source', { signal: controller.signal });
        if (!controller.signal.aborted) setSource(r.data.data);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    });
    return () => controller.abort();
  }, [session, attempt]);
  if (!session) return <Navigate to="/sign-in" replace />;
  if (error)
    return (
      <div className="page">
        Unable to load your archive.{' '}
        <button className="aud-tab" onClick={() => setAttempt((v) => v + 1)}>
          Retry
        </button>
      </div>
    );
  return source ? (
    <div className="page career" key={session.profile.id}>
      {render(source)}
    </div>
  ) : (
    <p role="status" className="page">
      Opening your private workspace…
    </p>
  );
}
export function PdfInput({ onText, disabled }: { onText: (s: string) => void; disabled?: boolean }) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function read(file: File) {
    if (file.size > 20 * 1024 * 1024) {
      setStatus('Choose a PDF under 20 MB.');
      return;
    }
    setBusy(true);
    setStatus('Reading PDF on this device…');
    try {
      const pdf = await import('pdfjs-dist');
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdf.GlobalWorkerOptions.workerSrc = worker.default;
      const doc = await pdf.getDocument({ data: await file.arrayBuffer() }).promise;
      try {
        if (doc.numPages > 40) {
          setStatus('Use a résumé with 40 pages or fewer.');
          return;
        }
        const pages: string[] = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n);
          const content = await page.getTextContent();
          pages.push(content.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : ' ') : '')).join(''));
          page.cleanup();
        }
        const text = pages.join('\n').trim();
        if (text.length < 20) {
          setStatus('No readable text. Paste the text or select a searchable PDF.');
          return;
        }
        onText(text);
        setStatus(doc.numPages + ' pages extracted locally. Review before use.');
      } finally {
        await doc.destroy();
      }
    } catch {
      setStatus('Unable to read this PDF. Try an unlocked text PDF or paste the text.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <label>
        Résumé or LinkedIn PDF
        <input
          type="file"
          accept="application/pdf"
          disabled={disabled || busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void read(f);
          }}
        />
      </label>
      <small role="status">{status}</small>
    </div>
  );
}
export const modelLabel = (s: Source) =>
  s.model
    ? (s.model.local ? 'On device' : 'External provider') + ' · ' + s.model.provider + ' / ' + s.model.model
    : 'No AI model configured';
