import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SERVER_DIR } from './db.js';

/**
 * SkillService writes into the source tree: view counters in src/skills/.usage.json, and any skill a model creates
 * under src/skills/agent-skills/<orgId>/. A benchmark run must leave the checkout as it found it.
 */
export class SkillsGuard {
    private usageBefore: string | null = null;

    constructor(private readonly skillsDir: string = path.join(SERVER_DIR, 'src', 'skills')) {}

    private get usageFile(): string {
        return path.join(this.skillsDir, '.usage.json');
    }

    snapshot(): void {
        this.usageBefore = existsSync(this.usageFile) ? readFileSync(this.usageFile, 'utf8') : null;
    }

    restore(orgId: string): void {
        if (this.usageBefore === null) rmSync(this.usageFile, { force: true });
        else writeFileSync(this.usageFile, this.usageBefore);
        rmSync(path.join(this.skillsDir, 'agent-skills', orgId), { recursive: true, force: true });
    }
}
