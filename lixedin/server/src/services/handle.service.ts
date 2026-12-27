import prisma from '../lib/prisma.js';

const RESERVED_HANDLES = new Set([
  'admin', 'api', 'www', 'lixedin', 'lens', 'me', 'search',
  'health', 'ingest', 'public', 'login', 'register', 'signup',
  'help', 'support', 'about', 'contact', 'terms', 'privacy',
  'feed', 'explore', 'discover', 'notifications', 'settings',
]);

const HANDLE_RE = /^[a-z0-9][a-z0-9-]{2,31}$/;

export function normaliseHandle(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').slice(0, 32);
}

export function isValidHandleFormat(handle: string): boolean {
  return HANDLE_RE.test(handle) && !RESERVED_HANDLES.has(handle);
}

/** Returns an available handle derived from the proposed value.
 *  Appends -2 … -99 until a free slot is found.
 *  Throws if no slot is available within 99 attempts.
 */
export async function resolveAvailableHandle(proposed: string): Promise<string> {
  const base = normaliseHandle(proposed);

  if (!HANDLE_RE.test(base)) {
    throw new Error(`Cannot derive a valid handle from "${proposed}"`);
  }

  // Check tombstones — permanently reserved
  const isTombstoned = await prisma.profileTombstone.findUnique({ where: { handle: base } });
  if (!isTombstoned) {
    const taken = await prisma.publicProfile.findUnique({ where: { handle: base } });
    if (!taken && !RESERVED_HANDLES.has(base)) return base;
  }

  // Try suffixed variants
  for (let i = 2; i <= 99; i++) {
    const candidate = `${base.slice(0, 28)}-${i}`;
    const tombstoned = await prisma.profileTombstone.findUnique({ where: { handle: candidate } });
    if (!tombstoned) {
      const taken = await prisma.publicProfile.findUnique({ where: { handle: candidate } });
      if (!taken) return candidate;
    }
  }

  throw new Error(`No available handle derived from "${proposed}"`);
}
