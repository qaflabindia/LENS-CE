import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import prisma from '../../lib/prisma.js';
import type { AgentCapabilityCall } from '../capabilities/capability.types.js';
import { resolveExistingPathWithin, resolveWorkspaceRoot } from '../capabilities/handlers/shared-paths.js';
import { CAPABILITY_NAMES } from '../constants.js';
import { RuntimeFilePolicyService } from './runtime-file-policy.service.js';

export interface StepAcceptanceCriterion {
    id: string;
    description: string;
}

export interface StepAcceptanceEvidenceInput {
    criterionId: string;
    artifactPath?: string;
    toolCallId?: string;
}

export interface VerifiedStepAcceptanceEvidence {
    schemaVersion: 1;
    verifiedAt: string;
    criteria: Array<{
        criterionId: string;
        description: string;
        artifact?: {
            path: string;
            sha256: string;
            sizeBytes: number;
            modifiedAt: string;
        };
        toolResult?: {
            toolCallId: string;
            capabilityName: string;
            completedAt: string;
        };
    }>;
}

type SequenceStepLike = {
    title?: string | null;
    metadata?: unknown;
    sipoc?: unknown;
};

const NON_EVIDENTIARY_CAPABILITIES = new Set<string>([
    CAPABILITY_NAMES.CLAIM_TASK,
    CAPABILITY_NAMES.COMPLETE_STEP,
    CAPABILITY_NAMES.DISCOVER_CAPABILITIES,
    CAPABILITY_NAMES.LIST_SHARED_FILES,
    CAPABILITY_NAMES.SKILLS_LIST,
    CAPABILITY_NAMES.SKILL_VIEW,
    CAPABILITY_NAMES.RECORD_POLICY_EVIDENCE,
]);

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
}

function normalizeCriterionId(value: string, index: number): string {
    const normalized = value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64);
    return normalized || `output-${index + 1}`;
}

export function deriveStepAcceptanceCriteria(step: SequenceStepLike): StepAcceptanceCriterion[] {
    const metadata = asRecord(step.metadata);
    const contract = asRecord(metadata.acceptanceContract);
    const configured = Array.isArray(contract.criteria) ? contract.criteria : [];
    const configuredCriteria = configured.flatMap((entry, index) => {
        const criterion = asRecord(entry);
        const description = typeof criterion.description === 'string' ? criterion.description.trim() : '';
        if (!description) return [];
        const configuredId = typeof criterion.id === 'string' ? criterion.id : description;
        return [{ id: normalizeCriterionId(configuredId, index), description }];
    });
    if (configuredCriteria.length > 0) return configuredCriteria;

    const outputs = asRecord(step.sipoc).outputs;
    if (Array.isArray(outputs)) {
        const outputCriteria = outputs.flatMap((entry, index) => {
            if (typeof entry !== 'string' || !entry.trim()) return [];
            return [{ id: `output-${index + 1}`, description: entry.trim() }];
        });
        if (outputCriteria.length > 0) return outputCriteria;
    }

    return [{
        id: 'step-result',
        description: `Verifiable result for ${step.title?.trim() || 'the active workflow step'}`,
    }];
}

async function sha256(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const hash = createHash('sha256');
        const stream = createReadStream(filePath);
        stream.on('error', reject);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}

export class StepAcceptanceService {
    static async verify(
        call: AgentCapabilityCall,
        stepExecution: {
            startedAt?: Date | null;
            createdAt?: Date | null;
            sequenceStep?: SequenceStepLike | null;
        },
        submittedEvidence: StepAcceptanceEvidenceInput[],
    ): Promise<{ ok: true; evidence: VerifiedStepAcceptanceEvidence } | { ok: false; message: string }> {
        const criteria = deriveStepAcceptanceCriteria(stepExecution.sequenceStep ?? {});
        const evidenceByCriterion = new Map<string, StepAcceptanceEvidenceInput>();
        for (const item of submittedEvidence) {
            if (!item || typeof item.criterionId !== 'string' || !item.criterionId.trim()) continue;
            if (evidenceByCriterion.has(item.criterionId)) {
                return { ok: false, message: `Duplicate acceptance evidence for criterion "${item.criterionId}".` };
            }
            evidenceByCriterion.set(item.criterionId, item);
        }

        const missing = criteria.filter((criterion) => !evidenceByCriterion.has(criterion.id));
        if (missing.length > 0) {
            return {
                ok: false,
                message:
                    `Step acceptance evidence is incomplete. Required criteria: ${criteria.map((criterion) => `${criterion.id} (${criterion.description})`).join('; ')}. ` +
                    'For every criterion, provide a workspace-relative artifactPath, a successful toolCallId from this active step, or both.',
            };
        }

        const workspaceRoot = await resolveWorkspaceRoot(
            call.workspaceRootId,
            call.orgId,
            call.workspaceUserId ?? undefined,
        );
        const policy = await RuntimeFilePolicyService.summary(call);
        const protectedPaths = new Set((policy?.protectedFiles ?? []).map((file) => file.path));
        const outputDirectory = policy?.outputDirectory ?? '.';
        const stepStartedAt = stepExecution.startedAt ?? stepExecution.createdAt ?? new Date(0);
        const verified: VerifiedStepAcceptanceEvidence['criteria'] = [];

        for (const criterion of criteria) {
            const submitted = evidenceByCriterion.get(criterion.id)!;
            if (!submitted.artifactPath && !submitted.toolCallId) {
                return { ok: false, message: `Criterion "${criterion.id}" has no artifactPath or toolCallId.` };
            }

            const record: VerifiedStepAcceptanceEvidence['criteria'][number] = {
                criterionId: criterion.id,
                description: criterion.description,
            };

            if (submitted.artifactPath) {
                const normalizedPath = path.posix.normalize(submitted.artifactPath);
                if (normalizedPath === '.' || normalizedPath.startsWith('../') || path.isAbsolute(normalizedPath)) {
                    return { ok: false, message: `Artifact path for "${criterion.id}" must be workspace-relative.` };
                }
                if (protectedPaths.has(normalizedPath)) {
                    return { ok: false, message: `Artifact "${normalizedPath}" is a protected source input, not a produced step output.` };
                }
                if (
                    outputDirectory !== '.'
                    && normalizedPath !== outputDirectory
                    && !normalizedPath.startsWith(`${outputDirectory}/`)
                ) {
                    return { ok: false, message: `Artifact "${normalizedPath}" is outside the discovered source folder "${outputDirectory}".` };
                }
                const fullPath = await resolveExistingPathWithin(workspaceRoot, normalizedPath);
                if (!fullPath) {
                    return { ok: false, message: `Artifact "${normalizedPath}" does not exist in the active workspace.` };
                }
                const fileStat = await stat(fullPath);
                if (!fileStat.isFile() || fileStat.size === 0) {
                    return { ok: false, message: `Artifact "${normalizedPath}" must be a non-empty file.` };
                }
                // Deliberately no freshness/mtime check here. complete_step is only
                // callable by the task's claimed, accountable party (DOER/REVIEWER,
                // already gated upstream by task ownership) — the assignee is
                // accountable for their own output regardless of when it was
                // produced, including work finished by hand before asking the agent
                // to pick up from there. Existence, non-empty, workspace-relative,
                // not a protected input, and inside the discovered output folder are
                // still enforced above.
                record.artifact = {
                    path: normalizedPath,
                    sha256: await sha256(fullPath),
                    sizeBytes: fileStat.size,
                    modifiedAt: fileStat.mtime.toISOString(),
                };
            }

            if (submitted.toolCallId) {
                if (!call.sessionKey) {
                    return { ok: false, message: `Tool evidence for "${criterion.id}" requires a durable agent session.` };
                }
                const events = await prisma.agentEvent.findMany({
                    where: {
                        eventType: 'TOOL_COMPLETED',
                        timestamp: { gte: stepStartedAt },
                        agentSession: { sessionKey: call.sessionKey },
                    },
                    orderBy: { sequence: 'desc' },
                    take: 300,
                    select: { payload: true, timestamp: true },
                });
                const completed = events.find((event) => {
                    const payload = asRecord(event.payload);
                    return payload.toolCallId === submitted.toolCallId && payload.ok === true;
                });
                if (!completed) {
                    return { ok: false, message: `Tool call "${submitted.toolCallId}" is not a successful result from this active step.` };
                }
                const payload = asRecord(completed.payload);
                const capabilityName = typeof payload.capabilityName === 'string' ? payload.capabilityName : '';
                if (!capabilityName || NON_EVIDENTIARY_CAPABILITIES.has(capabilityName)) {
                    return { ok: false, message: `Tool call "${submitted.toolCallId}" does not provide execution evidence for "${criterion.id}".` };
                }
                record.toolResult = {
                    toolCallId: submitted.toolCallId,
                    capabilityName,
                    completedAt: completed.timestamp.toISOString(),
                };
            }

            verified.push(record);
        }

        return {
            ok: true,
            evidence: {
                schemaVersion: 1,
                verifiedAt: new Date().toISOString(),
                criteria: verified,
            },
        };
    }
}
