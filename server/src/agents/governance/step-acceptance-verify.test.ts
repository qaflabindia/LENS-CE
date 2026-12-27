/**
 * StepAcceptanceService.verify — artifactPath evidence.
 *
 * Regression cover for a deliberate policy decision: complete_step's artifactPath
 * evidence no longer rejects a file whose modified-time predates the active step.
 * complete_step is only reachable by the task's already-accountable claimed party
 * (DOER/REVIEWER, gated upstream by task ownership) — an assignee who did the work
 * by hand before asking the agent to pick up from there must not be told their own
 * output "cannot prove this step completed" purely because of its timestamp.
 */

import { mkdtemp, mkdir, rm, writeFile, utimes } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentCapabilityCall } from '../capabilities/capability.types.js';

const previousSharedPath = process.env.LENS_SHARED_PATH;
let sharedRoot: string;
let StepAcceptanceService: typeof import('./step-acceptance.service.js')['StepAcceptanceService'];

const ORG_ID = 'org-1';

function call(): AgentCapabilityCall {
    return {
        id: 'call-1',
        name: 'complete_step',
        input: {},
        orgId: ORG_ID,
        taskId: 'task-1',
        agentRole: 'DOER',
        sessionKey: 'session-key-not-cached',
        workspaceRootId: 'workspace',
    };
}

describe('StepAcceptanceService.verify — artifactPath freshness', () => {
    beforeEach(async () => {
        // shared-paths.js reads LENS_SHARED_PATH into a module-level constant at
        // import time — without resetting the module registry, every test after
        // the first would keep resolving paths against the first test's (by then
        // deleted) tmpdir.
        vi.resetModules();
        sharedRoot = await mkdtemp(path.join(os.tmpdir(), 'lens-step-acceptance-'));
        process.env.LENS_SHARED_PATH = sharedRoot;
        const module = await import('./step-acceptance.service.js');
        StepAcceptanceService = module.StepAcceptanceService;
        await mkdir(path.join(sharedRoot, ORG_ID, 'workspace'), { recursive: true });
    });

    afterEach(async () => {
        if (sharedRoot) await rm(sharedRoot, { recursive: true, force: true });
        if (previousSharedPath === undefined) delete process.env.LENS_SHARED_PATH;
        else process.env.LENS_SHARED_PATH = previousSharedPath;
    });

    it('accepts a workspace artifact produced well before the active step started', async () => {
        const artifactPath = path.join(sharedRoot, ORG_ID, 'workspace', 'validated_dashboard.xlsx');
        await writeFile(artifactPath, 'deliverable content');
        // Backdate the file to a week before the step "started" — simulates work
        // the assignee finished by hand long before asking the agent to continue.
        const oldTime = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        await utimes(artifactPath, oldTime, oldTime);

        const result = await StepAcceptanceService.verify(
            call(),
            { startedAt: new Date(), sequenceStep: { title: 'Dashboard Validation' } },
            [{ criterionId: 'step-result', artifactPath: 'validated_dashboard.xlsx' }],
        );

        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(result.evidence.criteria[0]?.artifact?.path).toBe('validated_dashboard.xlsx');
        }
    });

    it('still rejects a genuinely missing artifact', async () => {
        // Pre-existing behaviour, unrelated to the freshness-check removal:
        // resolveExistingPathWithin's realpath() throws ENOENT for a path that
        // doesn't exist rather than returning null, so this surfaces as a
        // rejection here — the capability executor is what turns it into a clean
        // user-facing error one layer up.
        await expect(StepAcceptanceService.verify(
            call(),
            { startedAt: new Date(), sequenceStep: { title: 'Dashboard Validation' } },
            [{ criterionId: 'step-result', artifactPath: 'does_not_exist.xlsx' }],
        )).rejects.toThrow(/ENOENT/);
    });

    it('still rejects an empty artifact regardless of age', async () => {
        const artifactPath = path.join(sharedRoot, ORG_ID, 'workspace', 'empty.xlsx');
        await writeFile(artifactPath, '');

        const result = await StepAcceptanceService.verify(
            call(),
            { startedAt: new Date(), sequenceStep: { title: 'Dashboard Validation' } },
            [{ criterionId: 'step-result', artifactPath: 'empty.xlsx' }],
        );

        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.message).toContain('must be a non-empty file');
    });
});
