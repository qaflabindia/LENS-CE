interface ThemeRule {
  key: string;
  label: string;
  strong: string;
  weak: string;
}

const RULES: ThemeRule[] = [
  { key: 'ai', label: 'AI & machine learning',
    strong: 'ai|artificial intelligence|machine learning|deep learning|llms?|gpt|chatgpt|gen ?ai|generative|agentic|neural|openai|anthropic|copilot|nlp|computer vision',
    weak: 'agents?|prompts?|automation|chatbots?|models?|algorithms?|inference|embeddings?' },
  { key: 'quantum', label: 'Quantum',
    strong: 'quantum|qubits?|qkd|pqc|post-quantum|nqm|annealing',
    weak: 'cryptograph\\w*|photonic|superposition' },
  { key: 'finance', label: 'Finance & banking',
    strong: 'finance|financial|finances|banking|banks?|fintech|loans?|lending|debt|cfo|treasury|accounting|insurance|mutual funds?|upi|gst|ledger|wealth',
    weak: 'audit|tax|taxes|credit|equity|investments?|investors?|capital|payments?|stocks?|funding|profit|budget|cash|portfolio' },
  { key: 'security', label: 'Security & privacy',
    strong: 'cybersecurity|cyber|security|ransomware|phishing|encryption|zero trust|malware|vulnerabilit\\w+|breach|soc|infosec|privacy|gdpr|dpdp',
    weak: 'compliance|risk|threats?|authentication|identity|trust' },
  { key: 'engineering', label: 'Software & cloud',
    strong: 'software|cloud|devops|kubernetes|docker|microservices?|apis?|backend|frontend|full-?stack|developers?|engineering|engineers?|aws|azure|gcp|serverless|open source|github|architecture|codebase|programming|saas',
    weak: 'platform|code|coding|deployment|infrastructure|database|scalable|systems?|tech|technology' },
  { key: 'data', label: 'Data & analytics',
    strong: 'analytics|dashboards?|data warehouse|data lake|etl|sql|data science|data engineering|business intelligence|bi|big data|datasets?|data quality|data governance',
    weak: 'data|metrics|insights|reporting|kpis?|visuali[sz]ation' },
  { key: 'leadership', label: 'Leadership & management',
    strong: 'leadership|leaders?|managers?|mentor\\w*|coaching|culture|stakeholders?|ownership|ceo|cto|executives?',
    weak: 'management|team|teams|strategy|vision|decisions?|accountability|communication' },
  { key: 'careers', label: 'Careers & hiring',
    strong: 'hiring|hire|hired|recruit\\w*|resume|cv|interviews?|layoffs?|laid off|job search|careers?|promotion|salary|internships?|referrals?',
    weak: 'jobs?|roles?|candidates?|openings?|applications?|offer|joining|joined|new job' },
  { key: 'learning', label: 'Learning & events',
    strong: 'certification|certified|certificate|courses?|webinar|workshop|conference|summit|bootcamp|upskill\\w*|masterclass|keynote|students?|university|mba|phd|training',
    weak: 'learning|learn|session|talk|speaker|event|panel' },
  { key: 'business', label: 'Startups & business',
    strong: 'startups?|founders?|entrepreneur\\w*|venture|series [a-d]|funding round|go-to-market|gtm|b2b|b2c|customers?|sales|marketing|branding|pricing|mvp|revenue',
    weak: 'growth|market|business|clients?|brand|product' },
  { key: 'product', label: 'Product & design',
    strong: 'ux|ui|design thinking|product management|roadmap|user experience|figma|prd',
    weak: 'design|product|users|feature|features' },
  { key: 'economy', label: 'Economy & policy',
    strong: 'economy|economic|economics|inflation|gdp|tariffs?|rbi|interest rates?|recession|unemployment|fiscal|monetary|trade war|supply chain|brics|geopolitic\\w*|sanctions|exports?|imports?',
    weak: 'government|policy|policies|regulation|regulatory|global|trade|markets?|minister' },
  { key: 'politics', label: 'Politics & society',
    strong: 'election|elections|bjp|aap|parliament|politician\\w*|politics|political|modi|trump|democrat\\w*|communal|caste|hindu|muslim|protest\\w*|riots?|votes?|voting|opposition|propaganda|ceasefire',
    weak: 'congress|minister|government|nation|national|country|citizens|society|law|court|religion|religious|war|army' },
  { key: 'climate', label: 'Climate & energy',
    strong: 'climate|sustainability|esg|renewable|solar|carbon|emissions|electric vehicles?',
    weak: 'energy|green|ev|environment' },
  { key: 'health', label: 'Health & wellbeing',
    strong: 'health|healthcare|wellness|wellbeing|well-being|fitness|mental health|yoga|medical|hospital|doctors?|patients?|therapy|burnout|meditation|diet',
    weak: 'stress|sleep|exercise|mindfulness|healthy|care' },
  { key: 'life', label: 'Personal & life',
    strong: 'festival|diwali|christmas|eid|holi|birthday|anniversary|wedding|vacation|holiday|travel|trip|family|mother|father|wife|husband|son|daughter|kids?|friends?',
    weak: 'congratulations|grateful|blessed|thank you|thanks|happy|celebrat\\w+|life|journey|memories|proud|weekend|morning' },
  { key: 'culture', label: 'Entertainment & culture',
    strong: 'cricket|football|movies?|films?|actor|actress|celebrity|songs?|music|recipe|memes?|jokes?|ipl|bollywood|netflix|concert|novel|poem|poetry|artist|temple|church|mosque|prayer',
    weak: 'art|book|books|god|story|stories|sports|game|games|match' },
];

const compiled = RULES.map(r => ({
  key: r.key,
  label: r.label,
  strong: new RegExp(`\\b(?:${r.strong})\\b`, 'gi'),
  weak: new RegExp(`\\b(?:${r.weak})\\b`, 'gi'),
}));

export const THEMES: { key: string; label: string }[] = RULES.map(({ key, label }) => ({ key, label }));
export const THEME_KEYS = new Set(THEMES.map(t => t.key));
export const MAX_THEMES = 3;

const distinct = (re: RegExp, text: string): number => new Set([...text.matchAll(re)].map(m => m[0].toLowerCase())).size;
const occurrences = (re: RegExp, text: string): number => [...text.matchAll(re)].length;

export const WORK_THEMES = new Set(['ai', 'quantum', 'finance', 'security', 'engineering', 'data', 'leadership', 'careers', 'learning', 'business', 'product']);

/** What a post is about, read from its words. One strong word or two weaker ones place it in a theme; the best three are kept. */
export function themesOf(text: string | null | undefined): string[] {
  if (!text || !text.trim()) return [];
  return compiled
    .map(t => ({ key: t.key, strong: distinct(t.strong, text), weak: occurrences(t.weak, text) }))
    .filter(t => t.strong >= 1 || t.weak >= 2)
    .sort((a, b) => b.strong * 2 + b.weak - (a.strong * 2 + a.weak))
    .slice(0, MAX_THEMES)
    .map(t => t.key);
}

const LABELS = new Map(THEMES.map(t => [t.key, t.label]));
export const themeLabels = (keys: readonly string[]): string[] => keys.flatMap(k => LABELS.get(k) ?? []);

export const knownThemes = (keys: readonly string[] | undefined): string[] =>
  [...new Set((keys ?? []).filter(k => THEME_KEYS.has(k)))].slice(0, MAX_THEMES);
