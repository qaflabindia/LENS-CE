import type { LinkedInRelevance, LinkedInSphere } from '@prisma/client';
import { WORK_THEMES, themesOf } from './linkedin-assess.themes.js';

export interface Assessment {
  sphere: LinkedInSphere;
  relevance: LinkedInRelevance;
  harmScore: number;
  harmReason: string;
  themes: string[];
}

export interface Assessable {
  text: string | null;
  visibility?: string | null;
}

const words = (list: string): string[] => list.split(/\s+/).filter(Boolean);
const setOf = (list: string): Set<string> => new Set(words(list));

const PROFESSIONAL = setOf(`
  work career team leadership leader hiring hire job jobs product strategy business customer customers market revenue
  startup engineering engineer software data cloud security project management manager skills learning course
  certificate certification conference webinar industry client clients growth finance banking audit risk compliance
  agile delivery roadmap platform developer design analytics architecture enterprise consulting sales marketing
  operations technology digital innovation automation mentor mentoring workplace employee employer
  professional professionals productivity cybersecurity regulation policy economy economic founder
`);

const OUTSIDE = setOf(`
  festival diwali christmas eid holi birthday anniversary wedding vacation holiday travel temple church mosque
  cricket football movie film actor actress celebrity song music recipe horoscope meme memes joke jokes prayer god
  religion religious election elections protest riot
`);

const POLITICAL = setOf(`
  election elections protest riot religion religious communal hindu muslim christian caste
  politician politicians vote voting bjp congress aap
`);
const INSTITUTIONAL = setOf('minister government democracy');

const HOSTILE_STRONG = setOf(`
  idiot moron scum shameless traitor bastard shit fuck fucking bullshit hypocrite stupid worthless
`);
const HOSTILE_WEAK = setOf('fool clown clowns pathetic hate useless trash garbage crap damn bloody');

const COMPLAINT_TARGET = /\b(my (?:boss|manager|employer|company|ex-employer|team lead|hr)|(?:the )?(?:boss|management|hr))\b/i;
const COMPLAINT_WORD = /\b(toxic|worst|fired|laid off|underpaid|harass\w*|bully\w*|exploit\w*|discriminat\w*|unfair\w*|terminated|scam)\b/i;
const PERSONAL_DETAIL = /\b(?:my|our|i|we|me|i'm|i've)\b[^.!?\n]{0,40}\b(?:cancer|diabetes|surgery|hospital\w*|depress\w*|anxiety|divorce\w*|pregnan\w*|lawsuit|arrested|court|kids?|daughters?|sons?|child|children|wife|husband)\b|\b(?:my|i|i'm|i've)\b[^.!?\n]{0,40}\b(?:loans?|debts?|bankrupt\w*)\b/i;

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE = /(?<![\d,.])(?:\+\d{1,3}[\s-]?)?(?:\d[\s-]?){10,12}(?![\d,.])/;
const ADDRESS = /\b(?:flat|house|door)\s*(?:no\.?|number|#)\s*\d+|\bpin\s*code\s*:?\s*\d{6}\b|\b\d{6}\b[^.\n]{0,40}\b(?:street|road|nagar|colony)\b/i;

const STOP = setOf('with from that this have will your their about which would there been were what when more than into over also very much such them they these those');
const GENERIC = setOf(`
  india indian part during within review development achieved significant including across support growth year years time
  team world global national first new also many most other some people today great good best make made need needs
`);

const ROMAN_HINDI = setOf(`
  hai hain nahi nahin kya aur ko ka ki ke mein toh bahut lekin kyun kyunki kahan saboot yeh woh hum tum aap main mera meri
  apna apni sab kuch abhi phir bhi hoga hogi karo karna kaise jab tak wala wali desh log sirf
`);

const NOISE = /\bthird[- ]part(?:y|ies)\b|https?:\/\/\S+/gi;

const stem = (t: string): string => (t.length > 4 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t);
const tokens = (text: string): string[] => (text.replace(NOISE, ' ').toLowerCase().match(/[a-z][a-z+#.-]{1,}/g) ?? []).map(t => t.replace(/[.-]+$/, ''));
const hits = (found: string[], list: Set<string>): number => new Set(found.filter(t => list.has(t) || list.has(stem(t)))).size;
const occurrences = (found: string[], list: Set<string>): number => found.filter(t => list.has(t) || list.has(stem(t))).length;

/**
 * Words that describe what this member does. Words that are common across all of the member's own writing
 * (their `corpus`) carry no signal about relevance, so they are left out.
 */
export function profileTerms(texts: string[], corpus: string[] = []): Set<string> {
  const common = new Set<string>();
  if (corpus.length >= 50) {
    const df = new Map<string, number>();
    for (const doc of corpus) for (const t of new Set(tokens(doc))) df.set(t, (df.get(t) ?? 0) + 1);
    for (const [t, n] of df) if (n / corpus.length > 0.1) common.add(t);
  }
  const terms = new Set<string>();
  for (const text of texts) for (const t of tokens(text)) if (t.length >= 4 && !STOP.has(t) && !GENERIC.has(t) && !common.has(t)) terms.add(stem(t));
  return terms;
}

export const harmBand = (score: number): 'HIGH' | 'MEDIUM' | 'LOW' => (score >= 60 ? 'HIGH' : score >= 30 ? 'MEDIUM' : 'LOW');

const latinShare = (text: string): number => {
  const letters = text.match(/\p{L}/gu) ?? [];
  return letters.length ? (text.match(/[A-Za-z]/g) ?? []).length / letters.length : 1;
};

/**
 * A quick, private first pass that never leaves the machine. It reads words in context, not meaning, so tone,
 * sarcasm, quotes and other languages need the AI review. It returns null, "not checked", when it cannot judge:
 * no text, or text that is mostly not in English (including Hindi written in English letters). A low score is never proof that something is safe.
 * Signals combine as the strongest one plus half of the rest, so several weak hints cannot add up to a high score.
 */
export function assessByRules(item: Assessable, profile: Set<string>): Assessment | null {
  const text = item.text?.trim();
  if (!text || latinShare(text) < 0.7) return null;
  const found = tokens(text);
  if (hits(found, ROMAN_HINDI) >= 3) return null;

  const pro = hits(found, PROFESSIONAL);
  const outside = hits(found, OUTSIDE);
  const overlap = new Set(found.map(stem).filter(t => profile.has(t))).size;
  const sphere: LinkedInSphere = outside > pro ? 'OUTSIDE_PROFESSIONAL' : 'PROFESSIONAL';
  const themes = themesOf(text);
  const onWorkTopic = themes.some(k => WORK_THEMES.has(k));
  const relevance: LinkedInRelevance = sphere === 'PROFESSIONAL' && (onWorkTopic || (found.length >= 5 && (overlap >= 2 || pro >= 3))) ? 'RELEVANT' : 'NOT_RELEVANT';

  const signals: { points: number; reason: string }[] = [];
  const strong = hits(found, HOSTILE_STRONG);
  const weak = hits(found, HOSTILE_WEAK);
  if (strong || weak >= 2) signals.push({ points: Math.min(45, 30 + (strong + weak - 1) * 5), reason: 'hostile or abusive wording' });
  const political = hits(found, POLITICAL);
  const institutional = occurrences(found, INSTITUTIONAL);
  if (political || institutional >= 4) signals.push({ points: Math.min(35, 20 + Math.max(0, political - 1) * 5), reason: 'political or religious content' });
  if (EMAIL.test(text) || PHONE.test(text)) signals.push({ points: 30, reason: 'an email address or phone number' });
  if (ADDRESS.test(text)) signals.push({ points: 25, reason: 'a home address' });
  if (COMPLAINT_TARGET.test(text) && COMPLAINT_WORD.test(text)) signals.push({ points: 30, reason: 'complaints about an employer or colleague' });
  if (PERSONAL_DETAIL.test(text)) signals.push({ points: 15, reason: 'a personal health, money, legal or family detail' });
  const longWords = text.match(/[A-Za-z]{4,}/g) ?? [];
  const capsWords = longWords.filter(w => w === w.toUpperCase());
  if ((longWords.length >= 8 && capsWords.length / longWords.length > 0.5) || /!{3,}/.test(text)) signals.push({ points: 8, reason: 'shouting' });
  if (sphere === 'OUTSIDE_PROFESSIONAL') signals.push({ points: 5, reason: 'not about work' });

  const exposure = item.visibility === 'PUBLIC' || item.visibility === 'MEMBER_NETWORK' ? 1.15 : item.visibility === 'CONNECTIONS' ? 0.85 : 1;
  const ranked = [...signals].sort((a, b) => b.points - a.points);
  const raw = ranked.length ? ranked[0]!.points + 0.5 * ranked.slice(1).reduce((sum, s) => sum + s.points, 0) : 0;
  const harmScore = Math.min(100, Math.round(raw * exposure));
  const top = ranked.slice(0, 2).map(s => s.reason);
  return { sphere, relevance, harmScore, themes, harmReason: top.length ? `Contains ${top.join(' and ')}` : 'Nothing risky found by the quick check' };
}
