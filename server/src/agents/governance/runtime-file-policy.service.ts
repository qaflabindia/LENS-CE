import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { ExecutionPolicyService, type EffectiveExecutionPolicy } from '../../services/execution-policy.service.js';
import type { AgentCapabilityCall } from '../capabilities/capability.types.js';
import {
    getTenantSharedRoot,
    resolveExistingPathWithin,
    resolveWorkspaceRoot,
    resolveWritablePathWithin,
} from '../capabilities/handlers/shared-paths.js';

interface ProtectedFileRecord {
    path: string;
    sha256: string;
    sizeBytes: number;
}

interface RuntimeFilePolicyState {
    schemaVersion: 1;
    workspaceRootId: string;
    policy: EffectiveExecutionPolicy;
    capturedAt: string;
    protectedFiles: ProtectedFileRecord[];
    outputDirectory?: string;
    evidence: Partial<Record<PolicyEvidenceKind, PolicyEvidenceRecord>>;
}

export type PolicyEvidenceKind =
    | 'TEMPLATE_ROUND_TRIP'
    | 'VALIDATOR_EXIT_ZERO'
    | 'SEPARATE_VALIDATED_OUTPUT'
    | 'VISUAL_EVIDENCE';

interface PolicyEvidenceRecord {
    recordedAt: string;
    toolCallId?: string;
    outputPath?: string;
    sha256?: string;
    attestation?: {
        status: 'PASS';
        checkCount: number;
        checks: string[];
        artifacts: Array<{ path: string; sha256: string }>;
    };
}

export interface FilePolicyIntegrityResult {
    ok: boolean;
    violations: Array<{ path: string; expectedSha256: string; actualSha256: string | null; restored: boolean }>;
}

const stateCache = new Map<string, RuntimeFilePolicyState>();

async function sha256(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const hash = createHash('sha256');
        const stream = createReadStream(filePath);
        stream.on('error', reject);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
}

const VALIDATION_RESULT_PREFIX = 'LENS_VALIDATION_RESULT=';

function parseValidationResult(stdout: string): {
    status: 'PASS';
    checks: Array<{ name: string; passed: true }>;
    artifactPaths: string[];
} | null {
    const lines = stdout.split(/\r?\n/).filter((entry) => entry.startsWith(VALIDATION_RESULT_PREFIX));
    if (lines.length !== 1) return null;
    const line = lines[0];
    try {
        const result = asRecord(JSON.parse(line.slice(VALIDATION_RESULT_PREFIX.length)));
        if (result.status !== 'PASS' || !Array.isArray(result.checks) || result.checks.length === 0) return null;
        const checks = result.checks.flatMap((entry) => {
            const check = asRecord(entry);
            return typeof check.name === 'string' && check.name.trim() && check.passed === true
                ? [{ name: check.name.trim(), passed: true as const }]
                : [];
        });
        if (checks.length !== result.checks.length) return null;
        if (new Set(checks.map((check) => check.name)).size !== checks.length) return null;
        const artifactPaths = Array.isArray(result.artifactPaths)
            ? result.artifactPaths.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
            : [];
        if (Array.isArray(result.artifactPaths) && artifactPaths.length !== result.artifactPaths.length) return null;
        return { status: 'PASS', checks, artifactPaths };
    } catch {
        return null;
    }
}

function isRuntimeFilePolicyState(value: unknown): value is RuntimeFilePolicyState {
    const input = asRecord(value);
    return input.schemaVersion === 1
        && typeof input.workspaceRootId === 'string'
        && Array.isArray(input.protectedFiles)
        && Boolean(input.policy);
}

function sessionKey(call: AgentCapabilityCall): string {
    return call.sessionKey || `${call.orgId}:${call.taskId}:${call.agentRole}`;
}

function commonParentDirectory(paths: string[]): string {
    if (paths.length === 0) return '.';
    const directoryParts = paths.map((filePath) => path.posix.dirname(filePath).split('/').filter(Boolean));
    const common: string[] = [];
    const shortest = Math.min(...directoryParts.map((parts) => parts.length));
    for (let index = 0; index < shortest; index += 1) {
        const value = directoryParts[0][index];
        if (!directoryParts.every((parts) => parts[index] === value)) break;
        common.push(value);
    }
    return common.join('/') || '.';
}

function tracePolicy(
    call: AgentCapabilityCall,
    event: string,
    details: Record<string, unknown>,
): void {
    console.log('[RuntimePolicy]', JSON.stringify({
        event,
        sessionKey: sessionKey(call).slice(-16),
        taskId: call.taskId.slice(-12),
        agentRole: call.agentRole,
        ...details,
    }));
}

export class RuntimeFilePolicyService {
    static async captureManifest(
        call: AgentCapabilityCall,
        relativeFilePaths: string[],
    ): Promise<RuntimeFilePolicyState> {
        const key = sessionKey(call);
        const existing = await this.load(call);
        if (existing) return existing;

        const task = await prisma.task.findFirst({
            where: { id: call.taskId, orgId: call.orgId },
            select: { type: true, priority: true },
        });
        const policy = await ExecutionPolicyService.resolveForSession(
            call.orgId,
            call.agentRole,
            key,
            task?.type ?? null,
            task?.priority ?? null,
        );
        const protectedExtensions = new Set(policy.protectedExtensions);
        const workspaceRoot = await resolveWorkspaceRoot(
            call.workspaceRootId,
            call.orgId,
            call.workspaceUserId ?? undefined,
        );
        const protectedFiles: ProtectedFileRecord[] = [];

        for (const relativePath of [...new Set(relativeFilePaths)]) {
            if (!protectedExtensions.has(path.extname(relativePath).toLowerCase())) continue;
            const fullPath = await resolveExistingPathWithin(workspaceRoot, relativePath);
            if (!fullPath) continue;
            const fileHash = await sha256(fullPath);
            const fileStat = await stat(fullPath);
            protectedFiles.push({ path: relativePath, sha256: fileHash, sizeBytes: fileStat.size });
            await this.persistContentAddressedBackup(call.orgId, fullPath, fileHash);
        }

        const state: RuntimeFilePolicyState = {
            schemaVersion: 1,
            workspaceRootId: call.workspaceRootId,
            policy,
            capturedAt: new Date().toISOString(),
            protectedFiles,
            outputDirectory: commonParentDirectory(protectedFiles.map((file) => file.path)),
            evidence: {},
        };
        stateCache.set(key, state);
        await this.persistSessionSnapshot(call, state);
        tracePolicy(call, 'manifest_captured', {
            profileName: policy.profileName,
            profileVersion: policy.version,
            protectedFileCount: protectedFiles.length,
            protectedPaths: protectedFiles.map((file) => file.path),
        });
        return state;
    }

    static async assertWriteAllowed(call: AgentCapabilityCall, relativePath: string): Promise<string | null> {
        // A first-write capture used to hard-block the write and ask the model to
        // call list_shared_files first — purely pedagogical, since the checks below
        // already run against ensured.state (freshly captured either way) and give
        // full protection with no discovery step in between. That block cost a real
        // wasted turn on nearly every session's first write, confirmed in production
        // traffic, for a manifest the write itself no longer needs pre-announced.
        const ensured = await this.ensureManifest(call);
        const normalized = path.posix.normalize(relativePath);
        const protectedFile = ensured.state.protectedFiles.find((file) => file.path === normalized);
        if (protectedFile) {
            tracePolicy(call, 'write_blocked', { path: protectedFile.path, reasonCode: 'PROTECTED_INPUT_OVERWRITE' });
            return `Runtime policy blocked overwrite of protected input "${protectedFile.path}" (SHA-256 ${protectedFile.sha256}). Create a separate output file.`;
        }
        const outputDirectory = ensured.state.outputDirectory ?? '.';
        if (
            outputDirectory !== '.'
            && normalized !== outputDirectory
            && !normalized.startsWith(`${outputDirectory}/`)
        ) {
            tracePolicy(call, 'write_blocked', { path: normalized, reasonCode: 'OUTPUT_DIRECTORY_MISMATCH', outputDirectory });
            return `Runtime policy requires generated scripts and outputs to remain in the discovered source folder "${outputDirectory}". Use a workspace-relative path inside that folder.`;
        }
        return null;
    }

    static async assertExecutionAllowed(call: AgentCapabilityCall): Promise<string | null> {
        // Same reasoning as assertWriteAllowed: fall through to the real integrity
        // check against the freshly captured manifest instead of blocking first. The
        // baseline hashes were just recorded, so nothing has had a chance to diverge
        // — the check still runs and still protects, it just doesn't cost a turn to
        // do it.
        await this.ensureManifest(call);
        const integrity = await this.verify(call, true);
        if (integrity.ok) return null;
        tracePolicy(call, 'execution_blocked', {
            reasonCode: 'PRE_EXECUTION_INTEGRITY_FAILED',
            violations: integrity.violations.map((violation) => ({ path: violation.path, restored: violation.restored })),
        });
        return this.violationMessage('Protected inputs differed before script execution', integrity);
    }

    static async verifyAfterExecution(call: AgentCapabilityCall): Promise<FilePolicyIntegrityResult> {
        const integrity = await this.verify(call, true);
        tracePolicy(call, 'post_execution_integrity_checked', {
            outcome: integrity.ok ? 'PASS' : 'FAIL',
            violations: integrity.violations.map((violation) => ({ path: violation.path, restored: violation.restored })),
        });
        return integrity;
    }

    static async assertCompletionAllowed(call: AgentCapabilityCall): Promise<string | null> {
        const ensured = await this.ensureManifest(call);
        const state = ensured.state;
        if (state.protectedFiles.length === 0) return null;
        if (ensured.capturedNow) {
            return `Runtime file policy found protected workspace inputs that were not discovered during the run: ${state.protectedFiles.map((file) => file.path).join(', ')}. Inspect them before completing the step or task.`;
        }
        const integrity = await this.verify(call, true);
        if (integrity.ok) {
            tracePolicy(call, 'completion_integrity_checked', { outcome: 'PASS', protectedFileCount: state.protectedFiles.length });
            return null;
        }
        tracePolicy(call, 'completion_blocked', {
            reasonCode: 'COMPLETION_INTEGRITY_FAILED',
            violations: integrity.violations.map((violation) => ({ path: violation.path, restored: violation.restored })),
        });
        return this.violationMessage('Protected-input integrity check failed', integrity);
    }

    static async assertSubmissionAllowed(call: AgentCapabilityCall): Promise<string | null> {
        const integrityBlock = await this.assertCompletionAllowed(call);
        if (integrityBlock) return integrityBlock;
        const state = await this.load(call);
        if (!state || state.protectedFiles.length === 0) return null;
        const required: PolicyEvidenceKind[] = [];
        if (state.policy.settings.requireRoundTripCheck) required.push('TEMPLATE_ROUND_TRIP');
        if (state.policy.settings.requireValidatorExitCodeZero) required.push('VALIDATOR_EXIT_ZERO');
        if (state.policy.settings.requireSeparateValidatedOutput) required.push('SEPARATE_VALIDATED_OUTPUT');
        if (state.policy.settings.requireVisualEvidence) required.push('VISUAL_EVIDENCE');
        const missing = required.filter((kind) => {
            const evidence = state.evidence[kind];
            if (!evidence) return true;
            if (kind === 'VALIDATOR_EXIT_ZERO') return evidence.attestation?.status !== 'PASS';
            return false;
        });
        tracePolicy(call, 'submission_evidence_checked', {
            outcome: missing.length === 0 ? 'PASS' : 'FAIL',
            required,
            recorded: Object.keys(state.evidence),
            missing,
        });
        return missing.length > 0
            ? `Runtime policy evidence is incomplete: ${missing.join(', ')}. Record verified evidence with record_policy_evidence before submitting the task.`
            : null;
    }

    static async recordEvidence(
        call: AgentCapabilityCall,
        kind: PolicyEvidenceKind,
        input: { toolCallId?: string; outputPath?: string },
    ): Promise<{ ok: boolean; message?: string; evidence?: PolicyEvidenceRecord }> {
        const state = await this.load(call);
        const reject = (reasonCode: string, message: string) => {
            tracePolicy(call, 'evidence_rejected', { kind, reasonCode });
            return { ok: false as const, message };
        };
        if (!state) return reject('MANIFEST_NOT_CAPTURED', 'Call list_shared_files before recording runtime policy evidence.');
        let evidence: PolicyEvidenceRecord;

        if (kind === 'SEPARATE_VALIDATED_OUTPUT') {
            if (!input.outputPath) return reject('OUTPUT_PATH_REQUIRED', 'outputPath is required for separate-output evidence.');
            const normalized = path.posix.normalize(input.outputPath);
            if (state.protectedFiles.some((file) => file.path === normalized)) {
                return reject('OUTPUT_IS_PROTECTED_INPUT', 'The validated output path is a protected input path.');
            }
            const workspaceRoot = await resolveWorkspaceRoot(
                call.workspaceRootId,
                call.orgId,
                call.workspaceUserId ?? undefined,
            );
            const output = await resolveExistingPathWithin(workspaceRoot, normalized);
            if (!output) return reject('OUTPUT_NOT_FOUND', 'The validated output does not exist inside the workspace.');
            const protectedExtensions = new Set(state.protectedFiles.map((file) => path.extname(file.path).toLowerCase()));
            if (!protectedExtensions.has(path.extname(normalized).toLowerCase())) {
                return reject('OUTPUT_TYPE_MISMATCH', 'The validated output type does not match a protected workbook input type.');
            }
            const outputHash = await sha256(output);
            if (state.protectedFiles.some((file) => file.sha256 === outputHash)) {
                return reject('OUTPUT_IDENTICAL_TO_INPUT', 'The validated output is byte-identical to a protected input.');
            }
            evidence = {
                recordedAt: new Date().toISOString(),
                outputPath: normalized,
                sha256: outputHash,
            };
        } else {
            if (!input.toolCallId) return reject('TOOL_CALL_ID_REQUIRED', 'toolCallId is required for this evidence type.');
            const completion = await this.findCompletedToolCall(call, input.toolCallId);
            if (!completion) {
                return reject(
                    'TOOL_COMPLETION_NOT_FOUND',
                    `No successful tool completion was found for toolCallId "${input.toolCallId}". ` +
                    'toolCallId must be the literal id from the tool_use block of an already-completed call in ' +
                    'this conversation, not the tool\'s name — copy it exactly as it appeared there. If the ' +
                    'relevant tool has not been run yet, run it first and use the id it returns.',
                );
            }
            const expectedCapability = kind === 'VISUAL_EVIDENCE' ? 'submit_visual_evidence' : 'code_run_script';
            if (completion.capabilityName !== expectedCapability) {
                return reject('CAPABILITY_MISMATCH', `${kind} requires evidence from ${expectedCapability}.`);
            }
            if ((kind === 'TEMPLATE_ROUND_TRIP' || kind === 'VALIDATOR_EXIT_ZERO') && completion.exitCode !== 0) {
                return reject('NON_ZERO_EXIT', `${kind} requires a code_run_script result with exitCode 0.`);
            }
            if (kind === 'TEMPLATE_ROUND_TRIP' && !completion.stdout.includes('LENS_POLICY_EVIDENCE:TEMPLATE_ROUND_TRIP:PASS')) {
                return reject('ROUND_TRIP_MARKER_MISSING', 'The round-trip tool result does not contain the required structural-pass marker.');
            }
            if (kind === 'VALIDATOR_EXIT_ZERO') {
                if (completion.truncated) {
                    return reject('VALIDATOR_OUTPUT_TRUNCATED', 'Validator output was truncated and cannot be used as complete evidence.');
                }
                const validationResult = parseValidationResult(completion.stdout);
                if (!validationResult) {
                    return reject(
                        'VALIDATION_RESULT_INVALID',
                        `Validator output must contain one ${VALIDATION_RESULT_PREFIX}{"status":"PASS","checks":[{"name":"...","passed":true}],"artifactPaths":["relative/output"]} line. Every check must be present and passed.`,
                    );
                }
                if (state.protectedFiles.length > 0 && validationResult.artifactPaths.length === 0) {
                    return reject('VALIDATOR_ARTIFACTS_MISSING', 'Validator evidence for protected-file work must reference at least one produced artifact path.');
                }
                const workspaceRoot = await resolveWorkspaceRoot(
                    call.workspaceRootId,
                    call.orgId,
                    call.workspaceUserId ?? undefined,
                );
                const artifacts: Array<{ path: string; sha256: string }> = [];
                for (const artifactPath of validationResult.artifactPaths) {
                    const normalized = path.posix.normalize(artifactPath);
                    if (normalized.startsWith('../') || path.isAbsolute(normalized)) {
                        return reject('VALIDATOR_ARTIFACT_PATH_INVALID', `Validator artifact path is outside the workspace: ${artifactPath}.`);
                    }
                    const fullPath = await resolveExistingPathWithin(workspaceRoot, normalized);
                    if (!fullPath) {
                        return reject('VALIDATOR_ARTIFACT_NOT_FOUND', `Validator-referenced artifact does not exist: ${normalized}.`);
                    }
                    artifacts.push({ path: normalized, sha256: await sha256(fullPath) });
                }
                evidence = {
                    recordedAt: new Date().toISOString(),
                    toolCallId: input.toolCallId,
                    attestation: {
                        status: 'PASS',
                        checkCount: validationResult.checks.length,
                        checks: validationResult.checks.map((check) => check.name),
                        artifacts,
                    },
                };
            } else {
                evidence = { recordedAt: new Date().toISOString(), toolCallId: input.toolCallId };
            }
        }

        state.evidence[kind] = evidence;
        stateCache.set(sessionKey(call), state);
        await this.persistSessionSnapshot(call, state);
        tracePolicy(call, 'evidence_recorded', {
            kind,
            toolCallId: evidence.toolCallId ?? null,
            outputPath: evidence.outputPath ?? null,
        });
        return { ok: true, evidence };
    }

    static async summary(call: AgentCapabilityCall) {
        const state = await this.load(call);
        if (!state) return null;
        return {
            profileId: state.policy.profileId,
            profileName: state.policy.profileName,
            version: state.policy.version,
            capturedAt: state.capturedAt,
            outputDirectory: state.outputDirectory ?? '.',
            protectedFiles: state.protectedFiles,
            evidence: state.evidence,
        };
    }

    private static async verify(call: AgentCapabilityCall, restore: boolean): Promise<FilePolicyIntegrityResult> {
        const state = await this.load(call);
        if (!state) return { ok: true, violations: [] };
        const workspaceRoot = await resolveWorkspaceRoot(
            call.workspaceRootId,
            call.orgId,
            call.workspaceUserId ?? undefined,
        );
        const violations: FilePolicyIntegrityResult['violations'] = [];

        for (const protectedFile of state.protectedFiles) {
            const currentPath = await resolveExistingPathWithin(workspaceRoot, protectedFile.path);
            const actualSha256 = currentPath ? await sha256(currentPath) : null;
            if (actualSha256 === protectedFile.sha256) continue;
            let restored = false;
            if (restore) {
                const destination = await resolveWritablePathWithin(workspaceRoot, protectedFile.path);
                if (destination) {
                    const backup = this.backupPath(call.orgId, protectedFile.sha256);
                    await copyFile(backup, destination);
                    restored = await sha256(destination) === protectedFile.sha256;
                }
            }
            violations.push({
                path: protectedFile.path,
                expectedSha256: protectedFile.sha256,
                actualSha256,
                restored,
            });
        }
        return { ok: violations.length === 0, violations };
    }

    private static violationMessage(prefix: string, integrity: FilePolicyIntegrityResult): string {
        const details = integrity.violations
            .map((violation) => `${violation.path}: expected ${violation.expectedSha256}, actual ${violation.actualSha256 ?? 'missing'}, restored=${violation.restored}`)
            .join('; ');
        return `${prefix}. ${details}. Do not retry the same destructive operation.`;
    }

    private static backupPath(orgId: string, fileHash: string): string {
        return path.join(getTenantSharedRoot(orgId), '.policy-snapshots', fileHash);
    }

    private static async persistContentAddressedBackup(orgId: string, source: string, fileHash: string) {
        const backup = this.backupPath(orgId, fileHash);
        await mkdir(path.dirname(backup), { recursive: true });
        await copyFile(source, backup, (await import('node:fs')).constants.COPYFILE_EXCL).catch(async (error: NodeJS.ErrnoException) => {
            if (error.code !== 'EEXIST') throw error;
            if (await sha256(backup) !== fileHash) {
                throw new Error(`Protected-input snapshot hash mismatch for ${fileHash}.`);
            }
        });
    }

    private static async ensureManifest(call: AgentCapabilityCall) {
        const existing = await this.load(call);
        if (existing) return { state: existing, capturedNow: false };
        const workspaceRoot = await resolveWorkspaceRoot(
            call.workspaceRootId,
            call.orgId,
            call.workspaceUserId ?? undefined,
        );
        const filePaths = await this.discoverFilePaths(workspaceRoot, workspaceRoot);
        const state = await this.captureManifest(call, filePaths);
        return { state, capturedNow: true };
    }

    private static async discoverFilePaths(root: string, directory: string): Promise<string[]> {
        const paths: string[] = [];
        const visit = async (current: string): Promise<void> => {
            if (paths.length >= 1000) return;
            const entries = await readdir(current, { withFileTypes: true });
            for (const entry of entries) {
                if (paths.length >= 1000) break;
                if (entry.name.startsWith('.')) continue;
                const fullPath = path.join(current, entry.name);
                if (entry.isDirectory()) {
                    await visit(fullPath);
                } else if (entry.isFile()) {
                    paths.push(path.relative(root, fullPath));
                }
            }
        };
        await visit(directory);
        return paths;
    }

    private static async findCompletedToolCall(call: AgentCapabilityCall, toolCallId: string) {
        if (!call.sessionKey) return null;
        const events = await prisma.agentEvent.findMany({
            where: {
                eventType: 'TOOL_COMPLETED',
                agentSession: { sessionKey: call.sessionKey },
            },
            orderBy: { sequence: 'desc' },
            take: 200,
            select: { payload: true },
        });
        for (const event of events) {
            const payload = asRecord(event.payload);
            if (payload.toolCallId !== toolCallId || payload.ok !== true) continue;
            const output = asRecord(payload.output);
            return {
                capabilityName: typeof payload.capabilityName === 'string' ? payload.capabilityName : '',
                exitCode: typeof output.exitCode === 'number' ? output.exitCode : null,
                stdout: typeof output.stdout === 'string' ? output.stdout : '',
                stderr: typeof output.stderr === 'string' ? output.stderr : '',
                truncated: output.truncated === true,
                filePath: typeof output.filePath === 'string' ? output.filePath : '',
            };
        }
        return null;
    }

    private static async load(call: AgentCapabilityCall): Promise<RuntimeFilePolicyState | null> {
        const key = sessionKey(call);
        const cached = stateCache.get(key);
        if (cached) return cached;
        if (!call.sessionKey) return null;
        const session = await prisma.agentSession.findUnique({
            where: { sessionKey: call.sessionKey },
            select: { runtimeConfigSnapshot: true },
        });
        const stored = asRecord(session?.runtimeConfigSnapshot).runtimeFilePolicy;
        if (!isRuntimeFilePolicyState(stored)) return null;
        const normalized: RuntimeFilePolicyState = {
            ...stored,
            outputDirectory: stored.outputDirectory ?? commonParentDirectory(stored.protectedFiles.map((file) => file.path)),
            evidence: asRecord(stored.evidence) as RuntimeFilePolicyState['evidence'],
        };
        stateCache.set(key, normalized);
        return normalized;
    }

    private static async persistSessionSnapshot(call: AgentCapabilityCall, state: RuntimeFilePolicyState) {
        if (!call.sessionKey) return;
        const session = await prisma.agentSession.findUnique({
            where: { sessionKey: call.sessionKey },
            select: { runtimeConfigSnapshot: true },
        });
        const current = asRecord(session?.runtimeConfigSnapshot);
        await prisma.agentSession.updateMany({
            where: { sessionKey: call.sessionKey },
            data: {
                runtimeConfigSnapshot: {
                    ...current,
                    runtimeFilePolicy: state,
                } as unknown as Prisma.InputJsonValue,
            },
        });
    }
}
