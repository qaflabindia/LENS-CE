import { mkdirSync, mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SkillsGuard } from './skills-guard.js';

const dirs: string[] = [];
const tempSkillsDir = (): string => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'skills-guard-'));
    dirs.push(dir);
    return dir;
};

afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('SkillsGuard', () => {
    it('removes a usage file and agent skills that the run created', () => {
        const dir = tempSkillsDir();
        const guard = new SkillsGuard(dir);
        guard.snapshot();
        writeFileSync(path.join(dir, '.usage.json'), '{"x":1}');
        mkdirSync(path.join(dir, 'agent-skills', 'org-1', 'made-up'), { recursive: true });
        mkdirSync(path.join(dir, 'agent-skills', 'org-2'), { recursive: true });
        guard.restore('org-1');
        expect(existsSync(path.join(dir, '.usage.json'))).toBe(false);
        expect(existsSync(path.join(dir, 'agent-skills', 'org-1'))).toBe(false);
        expect(existsSync(path.join(dir, 'agent-skills', 'org-2'))).toBe(true);
    });

    it('puts back the usage file that was there before', () => {
        const dir = tempSkillsDir();
        writeFileSync(path.join(dir, '.usage.json'), '{"before":true}');
        const guard = new SkillsGuard(dir);
        guard.snapshot();
        writeFileSync(path.join(dir, '.usage.json'), '{"after":true}');
        guard.restore('org-1');
        expect(readFileSync(path.join(dir, '.usage.json'), 'utf8')).toBe('{"before":true}');
    });
});
