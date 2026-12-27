/* What counts as proof that a role used a skill. A shared broad subject is not proof. */
export type Proof = 'named' | 'worded' | 'cued';

/* Skill families with the terms that show the work itself. Two different terms are needed. */
const FAMILIES: [RegExp, string][] = [
  [/six sigma|\blean\b|dfss/, 'six sigma|\\blean\\b|dmaic|defect|black belt'],
  [/process|automation|re engineering/, 'automat|re ?engineer|process (improvement|excellence|mapping|design|mining)|efficienc|workflow|cycle time|turnaround|\\brpa\\b|robotic'],
  [/report|metric|dashboard/, 'report|dashboard|\\bmetrics?\\b|\\bkpis?\\b|\\bmis\\b'],
  [/pric/, 'pric(e|ing)|margin|tariff'],
  [/treasury/, 'treasury|liquidity|cash flow|funding'],
  [/payroll/, 'payroll|salar|compensation'],
  [/bank account|accounting/, '\\bbank|account(ing|s)?\\b|reconcil|ledger'],
  [/financ|cost|profit|p l\b|variation|variance/, 'financ|\\bcosts?\\b|budget|forecast|revenue|margin|profit|p&l|varianc'],
  [/risk|compliance|control|audit/, '\\brisk|audit|compliance|regulat|\\bcontrols?\\b|governance'],
  [/analytics?|analysis|mining|visuali|statistic|predictive|data science/, 'analytics|statistic|predictive|visuali[sz]|data (mining|science|model)|\\bmodel(s|ling|ing)\\b'],
  [/natural language|nlp|text classif/, '\\bnlp\\b|natural language|text (classif|mining|analytics)|document (classif|extraction)|language model'],
  [/computer vision/, 'computer vision|image|\\bocr\\b|video'],
  [/large language|llm|generative|agentic/, '\\bllms?\\b|large language|generative|gen ?ai|agentic|\\bagents?\\b|\\brag\\b|retrieval augmented|gemini|\\bgpt'],
  [/machine learning|deep learning|neural|artificial intelligence|aiml|model selection/, 'machine learning|\\bml\\b|deep learning|neural|artificial intelligence|\\bai\\b|aiml|model (training|selection|serving)'],
  [/cloud|bigquery|vertex/, '\\bcloud\\b|\\bgcp\\b|\\baws\\b|azure|bigquery|vertex'],
  [/team lead|leadership/, '\\bled\\b|\\blead(ing)?\\b|\\bheaded\\b|\\bteams?\\b|mentor|coach|hir(ed|ing)'],
  [/training/, 'train(ed|ing)|mentor|coach|academic|teach|curriculum|workshop'],
  [/stakeholder|liaison|requirement|business analysis/, 'stakeholder|\\bclients?\\b|requirement|liais|cross functional|business (unit|partner|team)'],
  [/change|transformation/, 'transformation|change management|adoption|moderni[sz]|migrat'],
];
const FILLER = new Set(['and', 'the', 'of', 'for', 'to', 'in', 'with', 'between', 'management', 'analysis', 'language', 'programming', 'computer', 'design', 'new', 'general']);
export const plain = (s: string) => ' ' + s.toLowerCase().replace(/&/g, ' & ').replace(/[^a-z0-9+#.&]+/g, ' ').replace(/\.(?= |$)/g, '') + ' ';
export const stem = (w: string) => w.replace(/(ations?|ments?|ings?|ers?|es|s|al|ive)$/, '');

/* One verdict for each record, in order. Words most records share tell them apart too little to count. */
export function prove(skill: string, records: string[]): (Proof | undefined)[] {
  const bodies = records.map(plain);
  const name = plain(skill.replace(/\(.*?\)/g, '')).trim();
  const short = skill.match(/\((.+?)\)/)?.[1];
  const has = (body: string, phrase: string) => body.includes(' ' + phrase + ' ');
  const words = name.split(' ').filter((w) => w.length > 2 && !FILLER.has(w));
  const rare = words.filter((w) => bodies.filter((b) => b.includes(' ' + stem(w))).length <= bodies.length / 2);
  const families = FAMILIES.filter(([skills]) => skills.test(plain(skill))).map(([, cues]) => new RegExp(cues, 'g'));
  return bodies.map((body) => {
    if (has(body, name) || (short && has(body, plain(short).trim()))) return 'named';
    if (words.length > 1 && rare.length && words.every((w) => body.includes(' ' + stem(w)))) return 'worded';
    const cued = families.some((cues) => new Set(Array.from(body.matchAll(cues), (m) => stem(m[0]))).size >= 2);
    return cued ? 'cued' : undefined;
  });
}
