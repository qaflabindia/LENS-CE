import type { Seniority } from './audience.types.js';

const SENIORITY_RULES: Array<[Seniority, RegExp]> = [
  ['C-suite/Founder', /\b(ceo|cto|cfo|coo|cio|cmo|cpo|ciso|chief|founder|co-?founder|owner|(?<!vice[ -])(?<!svp[ -])(?<!evp[ -])(?<!assistant )(?<!associate )president|managing partner|managing director|partner)\b/i],
  ['VP/Director', /\b(vp|vice president|svp|evp|avp|director|head of|head)\b/i],
  ['Manager', /\b(manager|lead|team lead|principal)\b/i],
  ['Senior/Staff', /\b(senior|sr\.?|staff|architect|consultant|specialist|scientist|engineer|analyst|developer)\b/i],
  ['Entry', /\b(intern|trainee|student|junior|jr\.?|associate|graduate|fresher)\b/i],
];

export function classifySeniority(headline: string | null | undefined): Seniority {
  if (!headline) return 'Unclassified';
  for (const [level, rule] of SENIORITY_RULES) {
    if (rule.test(headline)) return level;
  }
  return 'Unclassified';
}

export function companyFromHeadline(headline: string | null | undefined): string | null {
  if (!headline) return null;
  const match = headline.match(/\s(?:at|@)\s+([^|·•,]+)/i);
  return match ? match[1].trim() || null : null;
}

export type OpenerType = 'Question' | 'Stat' | 'Story' | 'How-to' | 'Announcement' | 'Bold claim' | 'Other';
export type FormatType = 'Listicle' | 'Short paragraphs' | 'Single block';

export function classifyOpener(text: string): OpenerType {
  const first = text.trim().split(/\n/)[0] ?? '';
  if (/\?\s*$/.test(first)) return 'Question';
  if (/^\W*\d/.test(first) || /\d+\s*%/.test(first)) return 'Stat';
  if (/^(how to|here'?s how|\d+ (steps|ways|tips))/i.test(first)) return 'How-to';
  if (/\b(excited|thrilled|proud|happy|pleased) to (announce|share)|announcing|introducing|launch/i.test(first)) return 'Announcement';
  if (/^(i |i'|my |when i|last (week|year|month)|years ago|yesterday)/i.test(first)) return 'Story';
  if (/\b(never|always|stop|nobody|everyone|wrong|myth|truth)\b/i.test(first)) return 'Bold claim';
  return 'Other';
}

export function classifyFormat(text: string): FormatType {
  const lines = text.split(/\n/).map(l => l.trim()).filter(Boolean);
  const listLines = lines.filter(l => /^([-•*▪→✅]|\d+[.)])\s/.test(l)).length;
  if (listLines >= 3) return 'Listicle';
  const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim()).length;
  return paragraphs >= 4 ? 'Short paragraphs' : 'Single block';
}

export function lengthBucket(text: string): 'Short (<500)' | 'Medium (500–1,500)' | 'Long (>1,500)' {
  if (text.length > 1500) return 'Long (>1,500)';
  return text.length >= 500 ? 'Medium (500–1,500)' : 'Short (<500)';
}
