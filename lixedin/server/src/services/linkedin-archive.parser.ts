import crypto from 'node:crypto';
import { parseCsvRecords } from '../lib/csv.js';
import { readZip } from '../lib/zip-reader.js';

export type ArchiveKind = 'PROFILE' | 'POSITION' | 'EDUCATION' | 'SKILL' | 'PROJECT' | 'PUBLICATION' | 'RECOMMENDATION' | 'POST' | 'REPOST' | 'ARTICLE' | 'MEDIA' | 'VOTE' | 'COMMENT' | 'REACTION';

export interface ParsedItem {
  kind: ArchiveKind;
  fingerprint: string;
  urn: string | null;
  targetUrn: string | null;
  commentId: string | null;
  url: string | null;
  text: string | null;
  data: Record<string, string> | null;
  occurredAt: Date | null;
}

export interface ParsedArchive {
  items: ParsedItem[];
  files: string[];
  /** Activity kinds whose file was in this archive, so absence from it means the item is gone from LinkedIn. */
  covered: ParsedItem['kind'][];
  warnings: string[];
}

interface FileSpec {
  file: string;
  required: string[];
  /** Fixes known quirks of LinkedIn's export before rows become items. */
  repair?: (rows: Record<string, string>[]) => Record<string, string>[];
  build: (row: Record<string, string>) => Omit<ParsedItem, 'fingerprint'> | null;
}

const empty = { urn: null, targetUrn: null, commentId: null, url: null, text: null, data: null, occurredAt: null };

export function fingerprint(kind: ArchiveKind, key: string): string {
  return crypto.createHash('sha256').update(`${kind}|${key}`).digest('hex');
}

function decode(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

export function postUrn(link: string): string | null {
  return decode(link).match(/urn:li:(?:share|ugcPost|activity|groupPost):[\d-]+/)?.[0] ?? null;
}

/** Only these post kinds can be removed through LinkedIn's Posts API. */
export const isApiDeletablePost = (urn: string | null): boolean => /^urn:li:(share|ugcPost):\d+$/.test(urn ?? '');

const DATE_START = /^\d{4}-\d{2}-\d{2}/;

/**
 * LinkedIn writes multi-line comments with the line breaks unquoted, so every extra
 * line arrives as its own row. A row that does not start with a date continues the last comment.
 */
export function mergeCommentLines(rows: Record<string, string>[]): Record<string, string>[] {
  const merged: Record<string, string>[] = [];
  for (const row of rows) {
    const last = merged[merged.length - 1];
    if (DATE_START.test(row['Date'] ?? '') || !last) { merged.push({ ...row }); continue; }
    const text = Object.values(row).join(',');
    last['Message'] = `${last['Message'] ?? ''}\n${text}`.trim();
  }
  return merged;
}

/** A comment link carries both the post and the comment: `commentUrn=urn:li:comment:(activity:1,2)`. */
export function commentRefs(link: string): { targetUrn: string; commentId: string } | null {
  const match = decode(link).match(/urn:li:comment:\(((?:share|ugcPost|activity):\d+),(\d+)\)/);
  return match ? { targetUrn: `urn:li:${match[1]}`, commentId: match[2] } : null;
}

function toDate(value: string): Date | null {
  if (!value) return null;
  const parsed = new Date(value.includes('T') ? value : value.replace(' ', 'T') + (value.length > 10 ? 'Z' : ''));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const FILE_KIND: Record<string, ParsedItem['kind'] | undefined> = {
  'shares.csv': 'POST', 'instantreposts.csv': 'REPOST', 'rich_media.csv': 'MEDIA', 'votes.csv': 'VOTE', 'comments.csv': 'COMMENT', 'reactions.csv': 'REACTION',
};

const SPECS: FileSpec[] = [
  {
    file: 'profile.csv',
    required: ['first name', 'last name'],
    build: row => ({
      ...empty,
      kind: 'PROFILE',
      text: row['Summary'] || null,
      data: { firstName: row['First Name'], lastName: row['Last Name'], headline: row['Headline'] ?? '', location: row['Geo Location'] ?? '' },
    }),
  },
  {
    file: 'positions.csv',
    required: ['company name', 'title'],
    build: row => ({
      ...empty,
      kind: 'POSITION',
      text: row['Description'] || null,
      data: {
        company: row['Company Name'], title: row['Title'], location: row['Location'] ?? '',
        startDate: row['Started On'] ?? '', endDate: row['Finished On'] ?? '',
      },
    }),
  },
  {
    file: 'education.csv',
    required: ['school name'],
    build: row => ({
      ...empty,
      kind: 'EDUCATION',
      text: row['Notes'] || null,
      data: { school: row['School Name'], degree: row['Degree Name'] ?? '', startDate: row['Start Date'] ?? '', endDate: row['End Date'] ?? '' },
    }),
  },
  {
    file: 'skills.csv',
    required: ['name'],
    build: row => (row['Name'] ? { ...empty, kind: 'SKILL', data: { name: row['Name'] } } : null),
  },
  {
    file: 'projects.csv',
    required: ['title'],
    build: row => row.Title ? {
      ...empty, kind: 'PROJECT', text: row.Description || null,
      data: { title: row.Title, startDate: row['Started On'] ?? '', endDate: row['Finished On'] ?? '',
        url: /^https?:\/\//i.test(row.Url) ? row.Url : '' },
    } : null,
  },
  {
    file: 'publications.csv',
    required: ['name'],
    build: row => row.Name ? {
      ...empty, kind: 'PUBLICATION', text: row.Description || null,
      data: { title: row.Name, publisher: row.Publisher ?? '', publishedAt: row['Published On'] ?? '',
        url: /^https?:\/\//i.test(row.Url) ? row.Url : '' },
    } : null,
  },
  {
    file: 'recommendations_received.csv',
    required: ['first name', 'last name', 'text', 'status'],
    build: row => row.Status === 'VISIBLE' && row.Text ? {
      ...empty, kind: 'RECOMMENDATION', text: row.Text,
      data: { giverName: [row['First Name'],row['Last Name']].filter(Boolean).join(' '),
        giverTitle: [row['Job Title'],row.Company].filter(Boolean).join(' at '), createdAt: row['Creation Date'] ?? '' },
    } : null,
  },
  {
    file: 'shares.csv',
    required: ['date', 'sharelink'],
    build: row => ({
      ...empty,
      kind: 'POST',
      urn: postUrn(row['ShareLink']),
      url: row['ShareLink'] || null,
      text: row['ShareCommentary'] || null,
      data: {
        sharedUrl: row['SharedUrl'] ?? '',
        mediaUrl: row['MediaUrl'] ?? '',
        visibility: row['Visibility'] ?? '',
        hasLink: row['SharedUrl'] ? 'yes' : 'no',
        hasMedia: row['MediaUrl'] ? 'yes' : 'no',
      },
      occurredAt: toDate(row['Date']),
    }),
  },
  {
    file: 'instantreposts.csv',
    required: ['date', 'link'],
    build: row => ({
      ...empty,
      kind: 'REPOST',
      urn: postUrn(row['Link']),
      targetUrn: postUrn(row['Link']),
      url: row['Link'] || null,
      occurredAt: toDate(row['Date']),
    }),
  },
  {
    file: 'rich_media.csv',
    required: ['date/time', 'media link'],
    build: row => {
      const description = (row['Media Description'] ?? '').trim();
      const link = (row['Media Link'] ?? '').trim();
      if (!link && (!description || description === '-')) return null;
      return {
        ...empty,
        kind: 'MEDIA',
        url: link || null,
        text: description && description !== '-' ? description : null,
        data: { mediaKind: row['Date/Time'].match(/uploaded (?:an? )?(?:feed )?(\w+)/i)?.[1]?.toLowerCase() ?? 'media' },
        occurredAt: mediaDate(row['Date/Time']),
      };
    },
  },
  {
    file: 'votes.csv',
    required: ['date', 'link', 'optiontext'],
    build: row => ({
      ...empty,
      kind: 'VOTE',
      targetUrn: postUrn(row['Link']),
      url: row['Link'] || null,
      text: row['OptionText'] || null,
      occurredAt: toDate(row['Date']),
    }),
  },
  {
    file: 'comments.csv',
    required: ['date', 'link', 'message'],
    repair: mergeCommentLines,
    build: row => {
      const refs = commentRefs(row['Link']);
      return {
        ...empty,
        kind: 'COMMENT',
        targetUrn: refs?.targetUrn ?? postUrn(row['Link']),
        commentId: refs?.commentId ?? null,
        url: row['Link'] || null,
        text: row['Message'] || null,
        occurredAt: toDate(row['Date']),
      };
    },
  },
  {
    file: 'reactions.csv',
    required: ['date', 'type', 'link'],
    build: row => ({
      ...empty,
      kind: 'REACTION',
      targetUrn: postUrn(row['Link']),
      url: row['Link'] || null,
      data: { type: row['Type'] },
      occurredAt: toDate(row['Date']),
    }),
  },
];

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** Rich_Media.csv words its date as "You uploaded a feed photo on June 12, 2026 at 9:15 AM (GMT)". */
export function mediaDate(text: string): Date | null {
  const m = text.match(/on ([A-Za-z]+) (\d{1,2}), (\d{4}) at (\d{1,2}):(\d{2}) ([AP]M)/);
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  if (!m || month < 0) return null;
  const hour = (Number(m[4]) % 12) + (m[6] === 'PM' ? 12 : 0);
  return new Date(Date.UTC(Number(m[3]), month, Number(m[2]), hour, Number(m[5])));
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unescapeHtml = (value: string): string =>
  value.replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, code: string) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
    const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });

/** Reads only what identifies an article (title, public link, created date); the article body is never kept. */
export function parseArticleHtml(html: string): Omit<ParsedItem, 'fingerprint'> | null {
  const link = html.match(/href="(https:\/\/www\.linkedin\.com\/pulse\/[^"]+)"/)?.[1];
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
  if (!link && !title) return null;
  const created = html.match(/Created on (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/)?.[1];
  return {
    ...empty,
    kind: 'ARTICLE',
    url: link ? unescapeHtml(link) : null,
    text: title ? unescapeHtml(title).trim() || null : null,
    occurredAt: created ? toDate(`${created}:00`) : null,
  };
}

function stableKey(item: Omit<ParsedItem, 'fingerprint'>): string {
  switch (item.kind) {
    case 'PROFILE': return 'profile';
    case 'POST': return item.urn ?? `${item.occurredAt?.toISOString()}|${item.text}`;
    case 'REPOST': return `${item.url}|${item.occurredAt?.toISOString()}`;
    case 'ARTICLE': return item.url ?? `${item.occurredAt?.toISOString()}|${item.text}`;
    case 'MEDIA': return `${item.occurredAt?.toISOString()}|${item.url ?? item.text}`;
    case 'VOTE': return `${item.url}|${item.occurredAt?.toISOString()}`;
    case 'COMMENT': return item.commentId ? `${item.targetUrn}|${item.commentId}` : `${item.url}|${item.occurredAt?.toISOString()}|${item.text}`;
    case 'REACTION': return `${item.url}|${item.data?.type}`;
    default: return Object.values(item.data ?? {}).join('|');
  }
}

const isArticleFile = (name: string): boolean => /(^|\/)articles\/(?:[^/]+\/)*[^/]+\.html$/i.test(name);

export function parseArchive(zip: Buffer): ParsedArchive {
  const entries = readZip(zip, name => !name.includes('__MACOSX') && !name.split('/').pop()?.startsWith('._') &&
    (SPECS.some(s => name.split('/').pop()?.toLowerCase() === s.file) || isArticleFile(name)));
  const byName = new Map(entries.filter(e => !isArticleFile(e.name)).map(e => [e.name.split('/').pop()!.toLowerCase(), e]));
  const items: ParsedItem[] = [];
  const files: string[] = [];
  const covered: ParsedItem['kind'][] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();

  for (const spec of SPECS) {
    const entry = byName.get(spec.file);
    if (!entry) continue;
    const parsedRows = parseCsvRecords(entry.read().toString('utf8'), spec.required);
    const rows = parsedRows && spec.repair ? spec.repair(parsedRows) : parsedRows;
    if (!rows) { warnings.push(`${spec.file}: columns not recognised, skipped`); continue; }
    files.push(spec.file);
    if (FILE_KIND[spec.file]) covered.push(FILE_KIND[spec.file]!);
    for (const row of rows) {
      const built = spec.build(row);
      if (!built) continue;
      const print = fingerprint(built.kind, stableKey(built));
      if (seen.has(print)) continue;
      seen.add(print);
      items.push({ ...built, fingerprint: print });
    }
  }
  const articles = entries.filter(e => isArticleFile(e.name));
  for (const entry of articles) {
    const built = parseArticleHtml(entry.read().toString('utf8'));
    if (!built) continue;
    const print = fingerprint('ARTICLE', stableKey(built));
    if (seen.has(print)) continue;
    seen.add(print);
    items.push({ ...built, fingerprint: print });
  }
  if (articles.length > 0) { files.push('articles/*.html'); covered.push('ARTICLE'); }
  if (files.length === 0) warnings.push('No LinkedIn data files found: upload the ZIP from LinkedIn’s “Get a copy of your data”');
  return { items, files, covered, warnings };
}
