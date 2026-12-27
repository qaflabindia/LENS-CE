export type UserRole = 'DOER' | 'REVIEWER' | 'CLIENT' | 'ADMIN' | 'SOVEREIGN_ADMIN';

export type AppSurface =
    | 'home'
    | 'dashboard'
    | 'clusters'
    | 'auditQueue'
    | 'commandCenter'
    | 'workforce'
    | 'insights'
    | 'exchange'
    | 'skills'
    | 'policies'
    | 'tools'
    | 'workspace'
    | 'risk'
    | 'admin'
    | 'help';

const ALL_ROLES = ['ADMIN', 'SOVEREIGN_ADMIN', 'DOER', 'REVIEWER', 'CLIENT'] as const;
const OPERATING_ROLES = ['ADMIN', 'REVIEWER', 'DOER', 'CLIENT'] as const;

export const ROLE_ACCESS = {
    home: ALL_ROLES,
    dashboard: ALL_ROLES,
    clusters: OPERATING_ROLES,
    auditQueue: ['ADMIN', 'REVIEWER'],
    commandCenter: ['ADMIN', 'REVIEWER', 'DOER'],
    workforce: OPERATING_ROLES,
    insights: OPERATING_ROLES,
    exchange: ALL_ROLES,
    skills: ['ADMIN', 'REVIEWER', 'DOER'],
    policies: ['ADMIN', 'SOVEREIGN_ADMIN'],
    tools: ['ADMIN', 'SOVEREIGN_ADMIN'],
    workspace: ALL_ROLES,
    risk: ['ADMIN', 'REVIEWER', 'SOVEREIGN_ADMIN'],
    admin: ['ADMIN', 'SOVEREIGN_ADMIN'],
    help: ALL_ROLES,
} as const satisfies Record<AppSurface, readonly UserRole[]>;

export function rolesFor(surface: AppSurface): readonly UserRole[] {
    return ROLE_ACCESS[surface];
}

export function canAccess(role: UserRole, surface: AppSurface): boolean {
    return rolesFor(surface).includes(role);
}
