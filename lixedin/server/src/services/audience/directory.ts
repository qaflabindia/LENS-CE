import { z } from 'zod';
import { createHash } from 'node:crypto';
import type { AudienceReport } from './audience.types.js';
import { AppError } from '../../middleware/errorHandler.js';

type People = AudienceReport['people'];
const normalize = (s: string) => s.trim().toLowerCase();
const pageSize = 25;
export const directoryQuery = z
  .object({
    revision: z.string().length(64),
    query: z.string().max(150).default(''),
    employer: z.string().max(500).default(''),
    connectionsOnly: z.boolean().default(false),
    cohort: z.union([z.literal(''), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)]).default(''),
    kind: z.string().max(50).default(''),
    level: z.string().max(80).default(''),
    page: z.number().int().min(1).max(1000000).default(1),
    sort: z.enum(['name', 'recent', 'count']).default('recent'),
  })
  .strict();

export function directory(people: People) {
  const employers = new Map<string, number>();
  const connections = new Map<string, number>();
  const entries = people.map((person) => {
    if (person.company) {
      const key = normalize(person.company);
      employers.set(person.company, 1 + (employers.get(person.company) ?? 0));
      if (person.connectedMonth) connections.set(key, 1 + (connections.get(key) ?? 0));
    }
    return {
      person,
      search: [person.name, person.headline, person.company, person.country, person.industry]
        .join(' ')
        .toLowerCase(),
    };
  });
  const ranked = [...employers].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const orders = {
    recent: [...entries].sort((a, b) => b.person.lastActivity.localeCompare(a.person.lastActivity)),
    name: [...entries].sort((a, b) => a.person.name.localeCompare(b.person.name)),
    count: entries,
  };
  const revision = createHash('sha256').update(JSON.stringify(people)).digest('hex');
  return {
    revision,
    ranked,
    orders,
    connections,
    peopleCount: people.length,
    levels: [...new Set(people.map((p) => p.seniority))],
    kinds: [...new Set(people.flatMap((p) => p.categories))],
  };
}
type Directory = ReturnType<typeof directory>;
export function summary<T extends { people: People; network: unknown }>(report: T, index: Directory) {
  const { people, network, ...rest } = report;
  const net = z
    .object({
      companies: z.array(z.string()).nullish(),
      outgoing: z.number().nullish(),
      activeFollows: z.number().nullish(),
      unidentified: z.number().nullish(),
    })
    .nullish()
    .parse(network);
  const { revision, levels, kinds, peopleCount, ranked } = index;
  return {
    ...rest,
    revision,
    levels,
    kinds,
    peopleCount,
    employers: ranked.slice(0, 8),
    employerCount: ranked.length,
    network: net
      ? {
          ...net,
          companies: net.companies
            ?.map((name) => ({ name, count: index.connections.get(normalize(name)) ?? 0 }))
            .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
        }
      : null,
  };
}
export function pageOf(index: Directory, params: z.infer<typeof directoryQuery>) {
  if (index.revision !== params.revision)
    throw new AppError(409, 'Your audience changed. Refresh the report.');
  const { cohort, employer, connectionsOnly, level, kind, sort } = params;
  const query = normalize(params.query);
  const company = normalize(employer);
  const matches = index.orders[sort].filter(
    ({ person: p, search }) =>
      (!cohort || p.connectedMonth === cohort) &&
      (!connectionsOnly || !!p.connectedMonth) &&
      (!employer || (connectionsOnly ? normalize(p.company ?? '') === company : p.company === employer)) &&
      (!level || p.seniority === level) &&
      (!kind || p.categories.includes(kind)) &&
      (!query || search.includes(query)),
  );
  const total = matches.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, params.page);
  const offset = (page - 1) * pageSize;
  return { total, page, pages, offset, rows: matches.slice(offset, offset + pageSize).map((e) => e.person) };
}

// Keep short-lived, profile-scoped indexes only. Never retain raw archives, sessions or message content.
const indexes = new Map<string, { index: Directory; timer: NodeJS.Timeout }>();
let size = 0;
export function invalidateDirectory(id: string) {
  const old = indexes.get(id);
  if (!old) return;
  clearTimeout(old.timer);
  size -= old.index.peopleCount;
  indexes.delete(id);
}
export function rememberDirectory(id: string, people: People) {
  const index = directory(people);
  invalidateDirectory(id);
  if (people.length > 50000) return index;
  while (indexes.size >= 64 || size + people.length > 50000)
    invalidateDirectory(indexes.keys().next().value!);
  const timer = setTimeout(() => invalidateDirectory(id), 90000);
  timer.unref();
  indexes.set(id, { index, timer });
  size += people.length;
  return index;
}
export function findDirectory(id: string) {
  return indexes.get(id)?.index;
}
