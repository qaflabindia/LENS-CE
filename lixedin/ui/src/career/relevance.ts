/* Which roles a skill is relevant to. Stated evidence always counts; otherwise the skill must belong to
   one of the role's main subjects, not merely share a word found somewhere in a long description. */
import type { Proof } from './evidence';

/* Subjects let a skill find its record when the record never uses the skill's exact words. */
export const SUBJECTS: RegExp[] = [
  /\b(ai|aiml|artificial|machine learning|deep learning|neural|natural language|nlp|llm|language models?|generative|agentic|agents?|claude|anthropic|vertex|gemini|classification|predictive|computer vision|model selection|qml|conscience|bot)\b/i,
  /\b(analytics?|data|bigquery|hbase|qlikview|visuali[sz]ation|mining|statistic\w*|trend|variation|insights?|model(l)?ing|mi controller)\b/i,
  /\b(operations?|six sigma|sigma|dfss|lean|process\w*|continuous improvement|continuous process|quality|signavio|manufacturing)\b/i,
  /\b(automat\w*|rpa|ui ?path|robotic|visual basic|macros?)\b/i,
  /\b(financ\w*|account\w*|treasury|cost|p&l|profit|pricing|payroll|cheque|check processing|bank\w*|trading|transfer|budget\w*|chartered|commerce)\b/i,
  /\b(risk|credit|control\w*|compliance|audit\w*|standards|governance|responsible)\b/i,
  /\b(report\w*|metrics|consolidat\w*|dashboards?)\b/i,
  /\b(leader\w*|lead|team|stakeholders?|appraisal|training|mentor\w*|resource|liaison|strateg\w*|change|transformations?|program\w*|performance|head of|vice president)\b/i,
  /\b(cloud|gcp|google cloud|vertex|bigquery|aws|azure)\b/i,
  /\b(software|systems?|python|programming|\.net|website|engineering|engg|manim\w*|computational)\b/i,
  /\bquantum\b/i,
  /\b(math\w*|manim\w*|computational|animation)\b/i,
  /\b(hardware|networking)\b/i,
  /\b(journalism)\b/i,
  /\b(campaign|marketing|google ad\w*|digital media)\b/i,
  /\b(consult\w*|requirements?|business analysis|launch\w*|liaison)\b/i,
];
export const subjects = (s: string) => SUBJECTS.flatMap((pattern, i) => (pattern.test(s) ? [i] : []));

/* A role's main subjects: named in its title, or met through two different terms. */
export function themes(title: string, body: string) {
  return SUBJECTS.flatMap((pattern, i) => {
    const hits = new Set(Array.from(body.toLowerCase().matchAll(new RegExp(pattern.source, 'gi')), (m) => m[0]));
    return pattern.test(title) || hits.size >= 2 ? [i] : [];
  });
}

/* A specialist field is not carried by a broad word beside it: "Data Journalism" is journalism, not data. */
export const SPECIALIST = [/quantum/, /journalism/].map((p) => SUBJECTS.findIndex((s) => p.test(s.source)));

export function relevant(skill: string, main: number[], proof?: Proof) {
  if (proof === 'named') return true;
  const own = subjects(skill),
    special = own.filter((s) => SPECIALIST.includes(s));
  if (special.length) return special.some((s) => main.includes(s));
  return !!proof || own.some((s) => main.includes(s));
}
