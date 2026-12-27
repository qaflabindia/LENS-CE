/** Returns true for both tenant ADMIN and SOVEREIGN_ADMIN. */
export const isAdminRole = (role: string): boolean =>
    role === 'ADMIN' || role === 'SOVEREIGN_ADMIN';

/** Returns true only for SOVEREIGN_ADMIN. */
export const isSovereignRole = (role: string): boolean =>
    role === 'SOVEREIGN_ADMIN';

/**
 * The platform-level root organisation that holds the Sovereign Admin.
 * It is never shown in tenant-facing listings.
 */
export const SYSTEM_ORG_DOMAIN = 'system.lens.internal';
