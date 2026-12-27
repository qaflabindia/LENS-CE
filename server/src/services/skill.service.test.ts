import { describe, expect, it, beforeEach } from 'vitest';
import { SkillService } from './skill.service.js';

describe('SkillService', () => {
    beforeEach(() => {
        SkillService.invalidateIndexCache();
    });

    describe('SKILL.md Validation and Discovery', () => {
        it('builds index prompt containing system skills', async () => {
            const indexPrompt = await SkillService.buildIndexPrompt();
            expect(indexPrompt).toContain('<available_skills>');
            expect(indexPrompt).toContain('doer:');
            expect(indexPrompt).toContain('reviewer:');
            expect(indexPrompt).toContain('</available_skills>');
        });

        it('reuses cached index prompt within TTL', async () => {
            const first = await SkillService.buildIndexPrompt();
            const second = await SkillService.buildIndexPrompt();
            expect(first).toBe(second);
        });

        it('builds relevant index prompt filtered by search query terms', async () => {
            const relevantPrompt = await SkillService.buildRelevantIndexPrompt(undefined, 'payroll processing');
            expect(relevantPrompt).toContain('<available_skills source="relevant-index"');
            expect(relevantPrompt).toContain('payroll-processing:');
        });

        it('views a system skill with full body and metadata', async () => {
            const skill = await SkillService.viewSkill('doer');
            expect(skill).not.toBeNull();
            expect(skill?.name).toBe('doer');
            expect(skill?.description).toBeTruthy();
            expect(skill?.createdBy).toBe('system');
            expect(skill?.body).toBeTruthy();
        });

        it('returns null when viewing a non-existent skill', async () => {
            const skill = await SkillService.viewSkill('non-existent-skill-xyz');
            expect(skill).toBeNull();
        });
    });

    describe('Skill Creation and Invariants', () => {
        it('rejects invalid skill name pattern (uppercase or invalid chars)', async () => {
            const result = await SkillService.createSkill('Invalid_Skill_NAME', 'content', 'org-1');
            expect(result.ok).toBe(false);
            expect(result.message).toContain('Invalid skill name');
        });

        it('rejects creating a skill with protected identity name', async () => {
            const result = await SkillService.createSkill('doer', 'content', 'org-1');
            expect(result.ok).toBe(false);
            expect(result.message).toContain('protected identity skill');
        });

        it('rejects content without required frontmatter or description', async () => {
            const noFrontmatter = 'This is just markdown without frontmatter.';
            const result1 = await SkillService.createSkill('test-skill-1', noFrontmatter, 'org-1');
            expect(result1.ok).toBe(false);
            expect(result1.message).toContain('must start with --- frontmatter');

            const missingDesc = `---
name: test-skill-1
version: 1.0.0
---
No description provided.`;
            const result2 = await SkillService.createSkill('test-skill-1', missingDesc, 'org-1');
            expect(result2.ok).toBe(false);
            expect(result2.message).toContain('must start with --- frontmatter block containing name and description');
        });

        it('rejects deleting protected identity skills', async () => {
            const result = await SkillService.deleteSkill('reviewer');
            expect(result.ok).toBe(false);
            expect(result.message).toContain('protected identity skill');
        });
    });
});

