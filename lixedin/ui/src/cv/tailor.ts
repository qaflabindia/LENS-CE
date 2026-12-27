import type { CV } from '../career/source';
const vocabulary = [
  'machine learning',
  'data science',
  'data engineering',
  'data governance',
  'product strategy',
  'stakeholder management',
  'project management',
  'program management',
  'enterprise architecture',
  'digital transformation',
  'artificial intelligence',
  'generative ai',
  'team leadership',
  'business development',
  'risk management',
  'financial planning',
  'change management',
  'cloud computing',
  'strategic planning',
  'deep learning',
  'natural language processing',
  'product management',
  'customer success',
  'supply chain',
  'distributed systems',
  'software engineering',
  'business intelligence',
  'continuous improvement',
  'power bi',
  'go to market',
  'public speaking',
];
const ignore = new Set(
  'about across after along also and any are based been before being both build building business can candidate candidates company deliver develop different doing each effective ensure excellent experience experienced field for from full good great have help high including industry into job key knowledge lead looking manage members minimum more must need new our other part please preferred proven qualification qualifications related relevant required requirements responsibilities role senior should skills strong team teams than that their the this through time track under use using very well what when will with work working years you your ability demonstrated record successful understanding support within degree opportunity looking take such position experience plus seek join able variety highly make which drive driving hands various needs projects solutions environment description ideal responsible collaborate related across cross functional'.split(
    ' ',
  ),
);
const normalize = (s: string) =>
  ' ' +
  s
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim() +
  ' ';
const includes = (s: string, key: string) => s.includes(normalize(key));
const metric =
  /\d+(?:[.,]\d+)?\s*(?:%|x\b|million|billion|users|people|teams|days|hours|clients|customers)|[$£€₹]\s*\d/i;
export function tailor(cv: CV, jd: string) {
  const job = normalize(jd);
  const text = normalize(
    [
      cv.summary,
      cv.tagline,
      ...cv.skills,
      ...cv.technologies,
      ...cv.education,
      ...cv.roles.flatMap((r) => [r.title, ...r.bullets]),
    ].join(' '),
  );
  const phrases = [
    ...new Set(
      [...cv.skills, ...cv.technologies, ...vocabulary]
        .map((x) => x.toLowerCase().trim())
        .filter((x) => x && includes(job, x)),
    ),
  ];
  const words = job
    .trim()
    .split(' ')
    .filter(
      (w) =>
        /^[a-z][a-z+#0-9]+$/.test(w) && !ignore.has(w) && !phrases.some((p) => includes(normalize(p), w)),
    );
  const counts = new Map<string, number>();
  for (const w of words) counts.set(w, 1 + (counts.get(w) ?? 0));
  const terms = [...phrases, ...[...counts].sort((a, b) => b[1] - a[1]).map(([w]) => w)].slice(0, 28);
  const hits = terms.filter((t) => includes(text, t));
  const gaps = terms.filter((t) => !includes(text, t));
  const score = (s: string) =>
    hits.reduce((n, k) => n + (includes(normalize(s), k) ? (k.includes(' ') ? 5 : 2) : 0), 0);
  const rank = (values: string[]) =>
    [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort((a, b) => score(b) - score(a));
  const roles = cv.roles.map((r) => ({
    ...r,
    bullets: [...new Set(r.bullets.map((s) => s.trim()))]
      .filter(Boolean)
      .sort((a, b) => score(b) - score(a) + Number(metric.test(b)) - Number(metric.test(a)))
      .slice(0, 5),
  }));
  const highlights = [...new Set(roles.flatMap((r) => r.bullets))]
    .filter((s) => metric.test(s) && s.length < 270 && (!terms.length || score(s) > 0))
    .sort((a, b) => score(b) - score(a))
    .slice(0, 2);
  const sentences = cv.summary
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const selected = new Set(rank(sentences).slice(0, 5));
  const summary =
    [...new Set(sentences)].filter((s) => selected.has(s)).join(' ') ||
    [
      cv.tagline,
      ...roles
        .map((r) => r.bullets[0])
        .filter(Boolean)
        .slice(0, 4),
    ].join(' ');
  const skills = rank(cv.skills);
  const technologies = rank(cv.technologies);
  const proof = hits.map((term) => ({
    term,
    role: roles.find((r) => r.bullets.some((b) => includes(normalize(b), term)))?.title,
  }));
  const shown = normalize(
    [
      cv.tagline,
      summary,
      ...roles.flatMap((r) => [r.title, ...r.bullets]),
      ...skills,
      ...technologies,
      ...cv.education,
    ].join(' '),
  );
  return {
    result: { ...cv, summary, roles, skills, technologies },
    proof,
    omitted: hits.filter((t) => !includes(shown, t)),
    hits,
    gaps,
    highlights,
    thin: roles.filter((r) => r.bullets.length < 3).length,
  };
}
export function focus(cv: CV) {
  const patterns: [string, RegExp][] = [
    ['Leadership', /strateg|lead|director|chief|founder|manag|executive|governance/i],
    ['Engineering', /software|design|architect|engineer|develop|platform|cloud|automat/i],
    ['Research & data', /research|data|analy|\bai\b|machine learning|science|innovation/i],
    ['Client work', /customer|client|consult|sales|partner|business development/i],
    ['Knowledge', /teach|mentor|train|author|writ|educat|lecture/i],
    ['Operations', /operation|quality|process|delivery|finance|audit|policy|compliance/i],
  ];
  const scores = patterns
    .map(([label, re]) => ({
      label,
      n:
        cv.roles.reduce(
          (n, r) => n + Number(re.test(r.title)) * 3 + r.bullets.filter((t) => re.test(t)).length,
          0,
        ) +
        cv.skills.concat(cv.technologies).filter((s) => re.test(s)).length * 0.25,
    }))
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n)
    .slice(0, 5);
  if (!scores.length)
    scores.push({ label: cv.roles[0]?.title?.slice(0, 22) || cv.skills[0] || 'General practice', n: 1 });
  const sum = scores.reduce((s, x) => s + x.n, 0);
  const values = scores.map((x) => Math.floor((100 * x.n) / sum));
  for (let i = 0, left = 100 - values.reduce((a, b) => a + b, 0); i < left; i++) values[i]++;
  return { labels: scores.map((x) => x.label), values };
}
