import { describe, expect, it } from 'vitest';
import { canAccess, rolesFor, type AppSurface, type UserRole } from './roleAccess';

const roles: UserRole[] = ['DOER', 'REVIEWER', 'CLIENT', 'ADMIN', 'SOVEREIGN_ADMIN'];

const expected: Record<AppSurface, UserRole[]> = {
    home: ['ADMIN', 'SOVEREIGN_ADMIN', 'DOER', 'REVIEWER', 'CLIENT'],
    dashboard: ['ADMIN', 'SOVEREIGN_ADMIN', 'DOER', 'REVIEWER', 'CLIENT'],
    clusters: ['ADMIN', 'REVIEWER', 'DOER', 'CLIENT'],
    auditQueue: ['ADMIN', 'REVIEWER'],
    commandCenter: ['ADMIN', 'REVIEWER', 'DOER'],
    workforce: ['ADMIN', 'REVIEWER', 'DOER', 'CLIENT'],
    insights: ['ADMIN', 'REVIEWER', 'DOER', 'CLIENT'],
    exchange: ['ADMIN', 'SOVEREIGN_ADMIN', 'DOER', 'REVIEWER', 'CLIENT'],
    skills: ['ADMIN', 'REVIEWER', 'DOER'],
    policies: ['ADMIN', 'SOVEREIGN_ADMIN'],
    tools: ['ADMIN', 'SOVEREIGN_ADMIN'],
    workspace: ['ADMIN', 'SOVEREIGN_ADMIN', 'DOER', 'REVIEWER', 'CLIENT'],
    risk: ['ADMIN', 'REVIEWER', 'SOVEREIGN_ADMIN'],
    admin: ['ADMIN', 'SOVEREIGN_ADMIN'],
    help: ['ADMIN', 'SOVEREIGN_ADMIN', 'DOER', 'REVIEWER', 'CLIENT'],
};

describe('role access policy', () => {
    it.each(Object.entries(expected) as [AppSurface, UserRole[]][])(
        'keeps %s navigation and route authorization aligned',
        (surface, allowedRoles) => {
            expect(rolesFor(surface)).toEqual(allowedRoles);
            expect(roles.filter((role) => canAccess(role, surface)).sort())
                .toEqual([...allowedRoles].sort());
        },
    );
});
