import { describe, expect, it } from 'vitest';
import { IOS_WEB_PARITY_MANIFEST } from './iosParityManifest';
import { ROLE_ACCESS, rolesFor, type AppSurface } from './roleAccess';

describe('iOS web parity manifest', () => {
    it('covers every role-gated web surface exactly once', () => {
        const entries = IOS_WEB_PARITY_MANIFEST.filter((entry) => entry.surface !== undefined);
        const surfaces = entries.map((entry) => entry.surface);

        expect(new Set(surfaces).size).toBe(surfaces.length);
        expect([...surfaces].sort()).toEqual((Object.keys(ROLE_ACCESS) as AppSurface[]).sort());
    });

    it('pins expected iOS roles to the web access policy', () => {
        for (const entry of IOS_WEB_PARITY_MANIFEST) {
            if (!entry.surface) continue;
            expect([...entry.expectedRoles].sort(), entry.area)
                .toEqual([...rolesFor(entry.surface)].sort());
        }
    });

    it('keeps each parity area tied to observable actions and contracts', () => {
        for (const entry of IOS_WEB_PARITY_MANIFEST) {
            expect(entry.actions.length, `${entry.area} actions`).toBeGreaterThan(0);
            expect(entry.endpoints.length, `${entry.area} endpoints`).toBeGreaterThan(0);
        }
    });
});
