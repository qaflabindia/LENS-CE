import { describe, expect, it } from 'vitest';
import { PolicyCatalogService } from './policy-catalog.service.js';

describe('PolicyCatalogService', () => {
    it('lists every built-in policy family exactly once', async () => {
        const families = await PolicyCatalogService.listBuiltInFamilies();

        expect(families.map((family) => family.id)).toEqual([
            'execution-validation',
            'capability-access',
            'models-cost',
            'network-filesystem',
            'secrets-credentials',
            'autonomy-approvals',
            'evidence-retention',
            'precedence-exceptions',
        ]);
        expect(new Set(families.map((family) => family.id)).size).toBe(families.length);
        expect(families.every((family) => family.builtIn)).toBe(true);
    });

    it('identifies the policy family currently managed directly in Policy Hub', async () => {
        const families = await PolicyCatalogService.listBuiltInFamilies();

        expect(families.filter((family) => family.managementState === 'MANAGED_HERE'))
            .toEqual([expect.objectContaining({ id: 'execution-validation' })]);
        expect(families.every((family) => family.enforcementPoints.length > 0 && family.rules.length > 0)).toBe(true);
    });

    it('builds the runtime prompt from all Markdown policy documents', async () => {
        const prompt = await PolicyCatalogService.buildRuntimePrompt({
            profileName: 'Test profile',
            profileVersion: '3',
            profileSource: 'hub-profile',
            protectedExtensions: '.xlsx',
            requireRoundTripCheck: 'yes',
            requireValidatorExitCodeZero: 'yes',
            requireSeparateValidatedOutput: 'yes',
            requireVisualEvidence: 'no',
        });

        expect(prompt).toContain('<runtime_policy_hub>');
        expect(prompt).toContain('<policy_document id="execution-validation"');
        expect(prompt).toContain('<policy_document id="precedence-exceptions"');
        expect(prompt).toContain('Test profile v3');
        expect(prompt).not.toContain('{{profileName}}');
    });
});
