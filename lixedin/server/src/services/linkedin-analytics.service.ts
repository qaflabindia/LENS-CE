import { randomBytes } from 'node:crypto';
import prisma from '../lib/prisma.js';
import {
  authorizeUrl,
  exchangeCode,
  fetchMember,
  linkedInSettings,
  encryptToken,
  decryptToken,
} from './linkedin-api.service.js';

const followers = 'r_member_profileAnalytics';
const posts = 'r_member_postAnalytics';
const idFor = (id: string) => 'analytics:' + id;
const pending = new Map<string, { id: string; nonce: string; expires: number; scopes: string }>();
const random = () => randomBytes(24).toString('hex');

export function startAnalytics(id: string, mode: 'all' | 'followers' | 'posts') {
  for (const [key, item] of pending) if (item.expires <= Date.now() || item.id === id) pending.delete(key);
  const state = 'analytics.' + random();
  const nonce = random();
  const scopes =
    'openid profile ' + (mode === 'all' ? followers + ' ' + posts : mode === 'followers' ? followers : posts);
  const url = authorizeUrl(state, { ...linkedInSettings(), scopes });
  pending.set(state, { id, nonce, expires: Date.now() + 600000, scopes });
  return { nonce, url };
}

export async function finishAnalytics(
  state: string,
  nonce: string | undefined,
  code: unknown,
  error: unknown,
) {
  const item = pending.get(state);
  if (!item || nonce !== item.nonce || item.expires <= Date.now()) return 'expired';
  pending.delete(state);
  if (error === 'unauthorized_scope_error' || error === 'invalid_scope') return 'permissions';
  if (error || typeof code !== 'string') return 'denied';
  try {
    const settings = { ...linkedInSettings(), scopes: item.scopes };
    const token = await exchangeCode(code, settings);
    const member = await fetchMember(token.accessToken);
    const profile = await prisma.publicProfile.findUniqueOrThrow({
      where: { id: item.id },
      select: { account: { select: { linkedinSub: true } } },
    });
    const sub = profile.account?.linkedinSub;
    if (sub && member.personUrn !== 'urn:li:person:' + sub) return 'mismatch';
    if (!token.scope.split(/[ ,]+/).some((scope) => scope === followers || scope === posts))
      return 'permissions';
    const id = idFor(item.id);
    const data = {
      ...member,
      accessToken: encryptToken(token.accessToken, settings.tokenKey),
      scopes: token.scope,
      expiresAt: new Date(Date.now() + 1000 * token.expiresIn),
    };
    await prisma.linkedInConnection.upsert({ where: { id }, create: { id, ...data }, update: data });
    return 'connected';
  } catch {
    return 'failed';
  }
}

export async function disconnectAnalytics(profileId: string) {
  for (const [key, item] of pending) if (item.id === profileId) pending.delete(key);
  await prisma.linkedInConnection.deleteMany({ where: { id: idFor(profileId) } });
}

const queries = [
  'IMPRESSION',
  'MEMBERS_REACHED',
  'REACTION',
  'COMMENT',
  'RESHARE',
  'POST_SAVE',
  'POST_SEND',
  'LINK_CLICKS',
  'PREMIUM_CTA_CLICKS',
  'FOLLOWER_GAINED_FROM_CONTENT',
  'PROFILE_VIEW_FROM_CONTENT',
];
function restDate(d: Date) {
  return '(day:' + d.getUTCDate() + ',month:' + (d.getUTCMonth() + 1) + ',year:' + d.getUTCFullYear() + ')';
}
export async function readAnalytics(
  token: string,
  version: string,
  scopes: string,
  now = new Date(),
  request = fetch,
) {
  const end = new Date(now);
  end.setUTCHours(0, 0, 0, 0);
  const start = new Date(end.getTime() - 30 * 86400000);
  const range = '&dateRange=(start:' + restDate(start) + ',end:' + restDate(end) + ')';
  const allowed = scopes.split(/[ ,]+/);
  const metrics: Record<string, number> = {};
  const issues = new Set<string>();
  async function read(key: string) {
    const isFollowers = key === 'followers';
    if (!allowed.includes(isFollowers ? followers : posts)) {
      issues.add(isFollowers ? 'followers' : 'posts');
      return;
    }
    const path = isFollowers
      ? 'memberFollowersCount?q=me'
      : 'memberCreatorPostAnalytics?q=me&queryType=' + key + '&aggregation=TOTAL' + range;
    try {
      const response = await request('https://api.linkedin.com/rest/' + path, {
        redirect: 'error',
        signal: AbortSignal.timeout(9000),
        headers: {
          Authorization: 'Bearer ' + token,
          'LinkedIn-Version': version,
          'X-Restli-Protocol-Version': '2.0.0',
        },
      });
      if (!response.ok) {
        issues.add(
          response.status === 401
            ? 'expired'
            : response.status === 403
              ? 'permissions'
              : response.status === 429
                ? 'limit'
                : 'failed',
        );
        return;
      }
      const json = (await response.json()) as { elements?: Record<string, unknown>[] };
      const value = json.elements?.[0]?.[isFollowers ? 'memberFollowersCount' : 'count'];
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) metrics[key] = value;
      else issues.add('missing');
    } catch {
      issues.add('failed');
    }
  }
  await read('followers');
  if (!issues.has('expired') && !issues.has('limit')) {
    await read(queries[0]);
    if (!issues.has('expired') && !issues.has('limit') && allowed.includes(posts))
      await Promise.all(queries.slice(1).map(read));
  }
  return {
    connected: true,
    metrics,
    issues: [...issues],
    from: start.toISOString().slice(0, 10),
    through: new Date(end.getTime() - 86400000).toISOString().slice(0, 10),
    checkedAt: now.toISOString(),
  };
}

const running = new Map<string, ReturnType<typeof readAnalytics>>();
export async function getAnalytics(profileId: string,statusOnly=false) {
  const id = idFor(profileId);
  const row = await prisma.linkedInConnection.findUnique({ where: { id } });
  if (!row) return { connected: false, issues: [] };
  if (row.expiresAt <= new Date()) return { connected: true, issues: ['expired'] };
  if(statusOnly)return {connected:true,issues:[]};
  const key = id + ':' + row.updatedAt.getTime();
  const active = running.get(key);
  if (active) return active;
  const settings = linkedInSettings();
  const result = readAnalytics(
    decryptToken(row.accessToken, settings.tokenKey),
    settings.version,
    row.scopes,
  ).finally(() => running.delete(key));
  running.set(key, result);
  return result;
}
