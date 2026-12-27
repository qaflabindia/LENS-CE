import { describe, it, expect, beforeEach } from 'vitest';
import { ProgressStateMachine } from './progress-state-machine.js';
import type { AgentLoopProgressState } from '../types.js';

describe('ProgressStateMachine', () => {
    let fsm: ProgressStateMachine;

    beforeEach(() => {
        fsm = new ProgressStateMachine();
    });

    // ── initialProgressState ─────────────────────────────────────────────────

    describe('initialProgressState', () => {
        it('returns a valid BOOTSTRAP state', () => {
            const state = fsm.initialProgressState();
            expect(state.phase).toBe('BOOTSTRAP');
            expect(state.claimedTask).toBe(false);
            expect(state.capabilityDiscovery).toBe('pending');
            expect(state.skillDiscovery).toBe('pending');
            expect(state.selectedSkillNames).toBeNull();
            expect(state.schemaVersion).toBe(1);
        });

        it('does not include a hardcoded plan or pendingAction', () => {
            const state = fsm.initialProgressState() as unknown as Record<string, unknown>;
            expect(state['plan']).toBeUndefined();
            expect(state['pendingAction']).toBeUndefined();
        });
    });

    // ── normalizeProgressState ───────────────────────────────────────────────

    describe('normalizeProgressState', () => {
        it('returns initial state for null input', () => {
            const state = fsm.normalizeProgressState(null);
            expect(state.phase).toBe('BOOTSTRAP');
        });

        it('returns initial state for non-object input', () => {
            expect(fsm.normalizeProgressState('bad').phase).toBe('BOOTSTRAP');
            expect(fsm.normalizeProgressState(42).phase).toBe('BOOTSTRAP');
        });

        it('preserves valid fields from raw checkpoint', () => {
            const raw = {
                phase: 'EXECUTION',
                claimedTask: true,
                capabilityDiscovery: 'done',
                skillDiscovery: 'done',
                loadedSkills: ['my-skill'],
                selectedSkillNames: ['spreadsheet-analysis'],
                completedCapabilities: ['claim_task'],
                completedSteps: [],
                blockers: [],
                recentFailures: [],
                workingMemory: 'some notes',
                continuationCount: 2,
                updatedAt: '2024-01-01T00:00:00.000Z',
            };
            const state = fsm.normalizeProgressState(raw);
            expect(state.phase).toBe('EXECUTION');
            expect(state.claimedTask).toBe(true);
            expect(state.capabilityDiscovery).toBe('done');
            expect(state.loadedSkills).toEqual(['my-skill']);
            expect(state.selectedSkillNames).toEqual(['spreadsheet-analysis']);
            expect(state.continuationCount).toBe(2);
            expect(state.workingMemory).toBe('some notes');
        });

        it('defaults selectedSkillNames to null when absent from the checkpoint', () => {
            const state = fsm.normalizeProgressState({ phase: 'EXECUTION' });
            expect(state.selectedSkillNames).toBeNull();
        });

        it('silently drops legacy plan and pendingAction fields from old checkpoints', () => {
            const raw = { plan: ['step 1'], pendingAction: 'do something' };
            const state = fsm.normalizeProgressState(raw) as unknown as Record<string, unknown>;
            expect(state['plan']).toBeUndefined();
            expect(state['pendingAction']).toBeUndefined();
        });

        it('truncates workingMemory to 2000 chars', () => {
            const raw = { workingMemory: 'x'.repeat(2500) };
            const state = fsm.normalizeProgressState(raw);
            expect(state.workingMemory?.length).toBe(2000);
        });

        it('preserves durable workflow context across serialization', () => {
            const state = fsm.normalizeProgressState(JSON.parse(JSON.stringify({
                workflowObjective: 'Complete Sales MIS and submit it for review.',
                activeWorkflowStep: 'Dashboard Validation',
                remainingWorkflowSteps: ['Dashboard Validation'],
                workflowStepStatuses: [
                    { title: 'Load Data', status: 'COMPLETED', actorRole: 'DOER' },
                    { title: 'Dashboard Validation', status: 'ACTIVE', actorRole: 'DOER' },
                ],
            })));

            expect(state.workflowObjective).toBe('Complete Sales MIS and submit it for review.');
            expect(state.activeWorkflowStep).toBe('Dashboard Validation');
            expect(state.remainingWorkflowSteps).toEqual(['Dashboard Validation']);
            expect(state.workflowStepStatuses).toHaveLength(2);
            expect(JSON.stringify(fsm.buildRuntimeStateMessage(state, true)))
                .toContain('Durable workflow objective: Complete Sales MIS and submit it for review.');
        });

        it('preserves fulfilment capsules independently of conversation compaction', () => {
            const state = fsm.initialProgressState();
            fsm.appendFulfillmentCapsule(state, {
                step: 'Sanity Check',
                objective: 'Complete Sales MIS.',
                status: 'COMPLETED',
                actionsSummary: 'Validated schema and data quality.',
                toolResultsSummary: 'Zero validation errors.',
                struggle: 'Duplicate detection required a normalized key.',
                resolution: 'Normalized the key before reconciliation.',
                evidenceSummary: '907 records reconciled.',
                remainingWork: 'Slice and Dice.',
                nextStep: 'Slice and Dice',
                contextReach: 'REACHED_RELEVANT',
                contextNotes: 'All required validation evidence was available.',
                userMessage: 'Sanity Check completed.',
                createdAt: '2026-08-02T00:00:00.000Z',
            });

            const restored = fsm.normalizeProgressState(JSON.parse(JSON.stringify(state)));
            expect(restored.fulfillmentCapsules).toEqual([
                expect.objectContaining({
                    step: 'Sanity Check',
                    contextReach: 'REACHED_RELEVANT',
                    nextStep: 'Slice and Dice',
                }),
            ]);
            expect(JSON.stringify(fsm.buildRuntimeStateMessage(restored, true)))
                .toContain('Durable step fulfilments');
        });
    });

    // ── updateProgressState ──────────────────────────────────────────────────

    describe('updateProgressState', () => {
        let progress: AgentLoopProgressState;

        beforeEach(() => {
            progress = fsm.initialProgressState();
        });

        it('transitions to DISCOVERY after successful claim_task', () => {
            fsm.updateProgressState(progress, { id: '1', name: 'claim_task', input: {} }, { ok: true });
            expect(progress.phase).toBe('DISCOVERY');
            expect(progress.claimedTask).toBe(true);
        });

        it('resets run-scoped state but preserves pause cadence when reclaim starts a fresh run', () => {
            progress.pauseAfterEachStep = true;
            progress.completedCapabilities = ['code_run_script', 'complete_step'];
            progress.completedSteps = ['Load Data', 'Sanity Check'];
            progress.recentOutputPaths = ['old-dashboard.xlsx'];
            progress.workflowStepStatuses = [
                { title: 'Load Data', status: 'COMPLETED', actorRole: 'DOER' },
                { title: 'Sanity Check', status: 'COMPLETED', actorRole: 'DOER' },
                { title: 'Review', status: 'READY', actorRole: 'REVIEWER' },
            ];

            fsm.updateProgressState(
                progress,
                { id: '1', name: 'claim_task', input: { mode: 'RESTART' } },
                {
                    ok: true,
                    output: {
                        reopened: true,
                        executionMode: 'RESTART',
                        startingStep: 'Load Data',
                    },
                },
            );

            expect(progress).toMatchObject({
                phase: 'DISCOVERY',
                pauseAfterEachStep: true,
                completedCapabilities: ['claim_task'],
                completedSteps: [],
                recentOutputPaths: [],
                activeWorkflowStep: 'Load Data',
                remainingWorkflowSteps: ['Load Data', 'Sanity Check'],
            });
            expect(progress.workflowStepStatuses).toEqual([
                { title: 'Load Data', status: 'READY', actorRole: 'DOER' },
                { title: 'Sanity Check', status: 'BLOCKED', actorRole: 'DOER' },
                { title: 'Review', status: 'BLOCKED', actorRole: 'REVIEWER' },
            ]);
        });

        it('marks capabilityDiscovery done after discover_capabilities', () => {
            fsm.updateProgressState(progress, { id: '1', name: 'discover_capabilities', input: {} }, { ok: true });
            expect(progress.capabilityDiscovery).toBe('done');
        });

        it('marks skillDiscovery done after skills_list', () => {
            fsm.updateProgressState(progress, { id: '1', name: 'skills_list', input: {} }, { ok: true });
            expect(progress.skillDiscovery).toBe('done');
        });

        it('adds skill name to loadedSkills after skill_view', () => {
            fsm.updateProgressState(progress, { id: '1', name: 'skill_view', input: { name: 'my-skill' } }, { ok: true });
            expect(progress.loadedSkills).toContain('my-skill');
        });

        it('transitions to DONE after submit_task', () => {
            fsm.updateProgressState(progress, { id: '1', name: 'submit_task', input: {} }, { ok: true });
            expect(progress.phase).toBe('DONE');
        });

        it('transitions to DONE after approve_task', () => {
            fsm.updateProgressState(progress, { id: '1', name: 'approve_task', input: {} }, { ok: true });
            expect(progress.phase).toBe('DONE');
        });

        it('transitions to BLOCKED and records blocker after hold_task', () => {
            fsm.updateProgressState(
                progress,
                { id: '1', name: 'hold_task', input: {} },
                { ok: true, safeMessage: 'Waiting for data' },
            );
            expect(progress.phase).toBe('BLOCKED');
            expect(progress.blockers).toContain('Waiting for data');
        });

        it('stores workingMemory from heartbeat result', () => {
            fsm.updateProgressState(
                progress,
                { id: '1', name: 'heartbeat', input: {} },
                { ok: true, output: { workingMemory: 'checkpoint note' } },
            );
            expect(progress.workingMemory).toBe('checkpoint note');
        });

        it('stores exact shared-file paths in the durable progress state', () => {
            fsm.updateProgressState(
                progress,
                { id: '1', name: 'list_shared_files', input: {} },
                {
                    ok: true,
                    output: {
                        workspaceRootId: 'task/task-1',
                        folder: 'Sales MIS',
                        entries: [
                            { path: 'Sales MIS/daily_bank_sales_data_2025.xlsx' },
                            { path: 'Sales MIS/daily_bank_sales_dashboard_2025.xlsx' },
                        ],
                    },
                },
            );

            expect(progress.fileManifest).toMatchObject({
                workspaceRootId: 'task/task-1',
                folder: 'Sales MIS',
                paths: [
                    'Sales MIS/daily_bank_sales_data_2025.xlsx',
                    'Sales MIS/daily_bank_sales_dashboard_2025.xlsx',
                ],
            });
            const runtimeState = fsm.buildRuntimeStateMessage(progress, true);
            const text = (runtimeState.content[0] as { type: 'text'; text: string }).text;
            expect(text).toContain('Sales MIS/daily_bank_sales_data_2025.xlsx');
        });

        it('persists a written script path and resolves a subsequent pathless run', () => {
            fsm.updateProgressState(
                progress,
                { id: 'write-1', name: 'code_write_file', input: { content: 'print("ok")' } },
                { ok: true, output: { filePath: 'Sales MIS/inspect_files.py', bytes: 11 } },
            );

            const restored = fsm.normalizeProgressState(JSON.parse(JSON.stringify(progress)));
            expect(restored.lastWrittenScriptPath).toBe('Sales MIS/inspect_files.py');
            expect(restored.recentOutputPaths).toContain('Sales MIS/inspect_files.py');
            expect(fsm.resolveToolInput(restored, {
                id: 'run-1',
                name: 'code_run_script',
                input: {},
            })).toEqual({ filePath: 'Sales MIS/inspect_files.py' });
            expect(JSON.stringify(fsm.buildRuntimeStateMessage(restored, true)))
                .toContain('Last written script: Sales MIS/inspect_files.py');
        });

        it('does not reuse a stale script path after a failed write', () => {
            progress.lastWrittenScriptPath = 'old.py';
            fsm.updateProgressState(
                progress,
                { id: 'write-2', name: 'code_write_file', input: { content: 'print("new")' } },
                { ok: false, error: { code: 'INVALID_INPUT', message: 'write failed' } },
            );

            expect(progress.lastWrittenScriptPath).toBeNull();
            expect(fsm.resolveToolInput(progress, {
                id: 'run-2',
                name: 'code_run_script',
                input: {},
            })).toEqual({});
        });

        it('transitions to RECOVERY and records failure on error result', () => {
            fsm.updateProgressState(
                progress,
                { id: '1', name: 'submit_task', input: {} },
                { ok: false, error: { code: 'ERR', message: 'DB error' } },
            );
            expect(progress.phase).toBe('RECOVERY');
            expect(progress.recentFailures).toHaveLength(1);
            expect(progress.recentFailures[0].capabilityName).toBe('submit_task');
        });

        it('pins a grounded active error and clears it after successful recovery', () => {
            fsm.updateProgressState(
                progress,
                { id: '1', name: 'code_run_script', input: { filePath: 'inspect.py' } },
                {
                    ok: false,
                    safeMessage: 'Script failed',
                    error: { code: 'SCRIPT_FAILED', message: 'Script failed' },
                    diagnostic: {
                        schemaVersion: 1,
                        code: 'SCRIPT_FAILED',
                        category: 'DEPENDENCY',
                        stage: 'TOOL_EXECUTION',
                        capabilityName: 'code_run_script',
                        summary: 'Script failed',
                        rootCause: "ModuleNotFoundError: No module named 'pandas'",
                        retryable: true,
                        stateChanged: false,
                        externalStateUnknown: false,
                        fingerprint: 'abcdef1234567890',
                        diagnosticRef: 'diagnostic123',
                        occurredAt: new Date().toISOString(),
                    },
                },
            );

            expect(progress.activeErrors).toEqual([
                expect.objectContaining({
                    code: 'SCRIPT_FAILED',
                    rootCause: "ModuleNotFoundError: No module named 'pandas'",
                    diagnosticRef: 'diagnostic123',
                }),
            ]);
            const runtimeMessage = JSON.stringify(fsm.buildRuntimeStateMessage(progress, true));
            expect(runtimeMessage).toContain("ModuleNotFoundError: No module named 'pandas'");
            expect(runtimeMessage).toContain('ccr:diagnostic123');

            fsm.updateProgressState(
                progress,
                { id: '2', name: 'code_run_script', input: { filePath: 'inspect.py' } },
                { ok: true, output: { exitCode: 0 } },
            );
            expect(progress.activeErrors).toEqual([]);
        });

        it('appends capability name to completedCapabilities on every call', () => {
            fsm.updateProgressState(progress, { id: '1', name: 'heartbeat', input: {} }, { ok: true });
            fsm.updateProgressState(progress, { id: '2', name: 'log_event', input: {} }, { ok: true });
            expect(progress.completedCapabilities).toContain('heartbeat');
            expect(progress.completedCapabilities).toContain('log_event');
        });

        it('deduplicates repeated capability names via appendUnique', () => {
            fsm.updateProgressState(progress, { id: '1', name: 'heartbeat', input: {} }, { ok: true });
            fsm.updateProgressState(progress, { id: '2', name: 'heartbeat', input: {} }, { ok: true });
            expect(progress.completedCapabilities.filter((n) => n === 'heartbeat')).toHaveLength(1);
        });

        it('does not set pendingAction — that belongs to the agent', () => {
            fsm.updateProgressState(progress, { id: '1', name: 'claim_task', input: {} }, { ok: true });
            expect((progress as unknown as Record<string, unknown>)['pendingAction']).toBeUndefined();
        });
    });

    // ── buildRuntimeStateMessage ─────────────────────────────────────────────

    describe('buildRuntimeStateMessage', () => {
        it('returns a user text message containing phase and factual state', () => {
            const progress = fsm.initialProgressState();
            const msg = fsm.buildRuntimeStateMessage(progress, false);
            expect(msg.role).toBe('user');
            expect(msg.content[0].type).toBe('text');
            const text = (msg.content[0] as { type: 'text'; text: string }).text;
            expect(text).toContain('BOOTSTRAP');
        });

        it('labels the message as continuation when isContinuation is true', () => {
            const progress = fsm.initialProgressState();
            const msg = fsm.buildRuntimeStateMessage(progress, true);
            const text = (msg.content[0] as { type: 'text'; text: string }).text;
            expect(text).toContain('continuation');
        });

        it('does not inject Runtime rules or a hardcoded plan', () => {
            const progress = fsm.initialProgressState();
            const msg = fsm.buildRuntimeStateMessage(progress, false);
            const text = (msg.content[0] as { type: 'text'; text: string }).text;
            expect(text).not.toContain('Runtime rules');
            expect(text).not.toContain('Plan:');
            expect(text).not.toContain('Do not repeat');
            expect(text).not.toContain('Pending action');
        });

        it('includes agent-written working memory', () => {
            const progress = fsm.initialProgressState();
            progress.workingMemory = 'my notes from last turn';
            const msg = fsm.buildRuntimeStateMessage(progress, true);
            const text = (msg.content[0] as { type: 'text'; text: string }).text;
            expect(text).toContain('my notes from last turn');
        });
    });
});
