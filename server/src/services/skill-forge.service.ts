import { Prisma, SkillStatus, StepType } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { taskCapabilityRegistry } from '../agents/capabilities/capability.registry.js';
import { LensCapabilityExecutorService } from '../agents/collaboration/lens-capability-executor.service.js';
import type {
    JsonRecord,
    SkillExecutionContext,
    SkillStepInput,
    SkillTestCase,
    TestRunResult,
} from './intelligence-exchange.types.js';
import { isJsonRecord } from './intelligence-exchange.types.js';
import {
    applyInputMapping,
    applyOutputMapping,
    assertOutput,
    renderTemplate,
    validateRequiredVariables,
    withVariableDefaults,
} from './intelligence-exchange-utils.js';
import { normalizeVariables } from './prompt-studio.service.js';
import { LixProviderService } from './lix-provider.service.js';
import { registerLixSkillCapability } from './lix-skill-capability-registrar.service.js';

export interface SkillDefinitionInput {
    name: string;
    description: string;
    version?: string;
    inputSchema?: JsonRecord;
    outputSchema?: JsonRecord;
    steps?: SkillStepInput[];
    testSuite?: SkillTestCase[];
    requiredCapabilities?: string[];
    requiredProviders?: string[];
    pricing?: JsonRecord | null;
    metrics?: JsonRecord | null;
    license?: string;
}

export interface SkillDefinitionUpdateInput extends Partial<SkillDefinitionInput> {
    status?: SkillStatus;
}

export class SkillForgeService {
    private readonly capabilityExecutor = new LensCapabilityExecutorService();
    private readonly providerService = new LixProviderService();

    async listSkills(orgId: string) {
        return await prisma.skillDefinition.findMany({
            where: { orgId },
            include: { steps: { orderBy: { order: 'asc' } } },
            orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
        });
    }

    async getSkill(orgId: string, id: string) {
        return await prisma.skillDefinition.findFirst({
            where: { id, orgId },
            include: { steps: { orderBy: { order: 'asc' } } },
        });
    }

    async createSkill(orgId: string, authorDid: string, input: SkillDefinitionInput) {
        await this.validateSkillInput(orgId, input);
        return await prisma.skillDefinition.create({
            data: {
                orgId,
                authorDid,
                name: input.name,
                description: input.description,
                version: input.version ?? '1.0.0',
                inputSchema: (input.inputSchema ?? { type: 'object', properties: {} }) as Prisma.InputJsonValue,
                outputSchema: (input.outputSchema ?? { type: 'object', properties: {} }) as Prisma.InputJsonValue,
                testSuite: (input.testSuite ?? []) as unknown as Prisma.InputJsonValue,
                requiredCapabilities: input.requiredCapabilities ?? [],
                requiredProviders: input.requiredProviders ?? [],
                pricing: input.pricing ? input.pricing as Prisma.InputJsonValue : undefined,
                metrics: input.metrics ? input.metrics as Prisma.InputJsonValue : undefined,
                license: input.license ?? 'platform-only',
                steps: {
                    create: (input.steps ?? []).map(toStepCreateInput),
                },
            },
            include: { steps: { orderBy: { order: 'asc' } } },
        });
    }

    async updateSkill(orgId: string, id: string, input: SkillDefinitionUpdateInput) {
        const existing = await this.requireSkill(orgId, id);
        const merged: SkillDefinitionInput = {
            name: input.name ?? existing.name,
            description: input.description ?? existing.description,
            version: input.version ?? existing.version,
            inputSchema: isJsonRecord(input.inputSchema) ? input.inputSchema : asRecord(existing.inputSchema),
            outputSchema: isJsonRecord(input.outputSchema) ? input.outputSchema : asRecord(existing.outputSchema),
            steps: input.steps ?? existing.steps.map((step) => ({
                order: step.order,
                type: step.type.toLowerCase() as SkillStepInput['type'],
                programId: step.programId,
                capabilityName: step.capabilityName,
                inputMapping: asStringMap(step.inputMapping),
                outputMapping: asStringMap(step.outputMapping),
                condition: step.condition,
                humanApprovalConfig: asRecordOrNull(step.humanApprovalConfig),
            })),
            testSuite: input.testSuite ?? normalizeSkillTestCases(existing.testSuite),
            requiredCapabilities: input.requiredCapabilities ?? existing.requiredCapabilities,
            requiredProviders: input.requiredProviders ?? existing.requiredProviders,
            pricing: input.pricing ?? asRecordOrNull(existing.pricing),
            metrics: input.metrics ?? asRecordOrNull(existing.metrics),
            license: input.license ?? existing.license,
        };
        await this.validateSkillInput(orgId, merged);

        return await prisma.$transaction(async (tx) => {
            if (input.steps) {
                await tx.skillStep.deleteMany({ where: { skillId: id } });
            }
            const updated = await tx.skillDefinition.update({
                where: { id },
                data: {
                    name: input.name,
                    description: input.description,
                    version: input.version,
                    status: input.status,
                    inputSchema: input.inputSchema ? input.inputSchema as Prisma.InputJsonValue : undefined,
                    outputSchema: input.outputSchema ? input.outputSchema as Prisma.InputJsonValue : undefined,
                    testSuite: input.testSuite ? input.testSuite as unknown as Prisma.InputJsonValue : undefined,
                    requiredCapabilities: input.requiredCapabilities,
                    requiredProviders: input.requiredProviders,
                    pricing: input.pricing === null ? Prisma.JsonNull : input.pricing ? input.pricing as Prisma.InputJsonValue : undefined,
                    metrics: input.metrics === null ? Prisma.JsonNull : input.metrics ? input.metrics as Prisma.InputJsonValue : undefined,
                    license: input.license,
                    steps: input.steps ? { create: input.steps.map(toStepCreateInput) } : undefined,
                },
                include: { steps: { orderBy: { order: 'asc' } } },
            });
            if (updated.status === 'PUBLISHED' || updated.status === 'LISTED') {
                registerLixSkillCapability(updated);
            }
            return updated;
        });
    }

    async executeSkill(params: {
        orgId: string;
        id: string;
        input: JsonRecord;
        providerKey?: string | null;
        executionContext?: SkillExecutionContext;
        renderOnlyPrograms?: boolean;
    }) {
        const skill = await this.requireSkill(params.orgId, params.id);
        const output: JsonRecord = {};
        const steps: JsonRecord = {};
        const state: JsonRecord = {
            input: params.input,
            output,
            steps,
            last: null,
        };

        for (const step of skill.steps) {
            const mappedInput = applyInputMapping(asStringMap(step.inputMapping), state);
            const stepOutput = await this.executeStep({
                orgId: params.orgId,
                step,
                input: mappedInput,
                providerKey: params.providerKey,
                executionContext: params.executionContext,
                renderOnlyPrograms: params.renderOnlyPrograms,
            });
            writeStepState(steps, step.order, stepOutput);
            applyOutputMapping(asStringMap(step.outputMapping), output, stepOutput, step.order);
            state.last = stepOutput;
        }

        return {
            skillId: skill.id,
            skillName: skill.name,
            version: skill.version,
            output,
            steps,
        };
    }

    async runTests(orgId: string, id: string, providerKey?: string | null): Promise<TestRunResult> {
        const skill = await this.requireSkill(orgId, id);
        const testCases = normalizeSkillTestCases(skill.testSuite);
        const results = [];
        for (const testCase of testCases) {
            try {
                const execution = await this.executeSkill({
                    orgId,
                    id,
                    input: testCase.input,
                    providerKey,
                    renderOnlyPrograms: testCase.assertion !== 'llm_judge',
                });
                const assertion = assertOutput(
                    testCase.assertion,
                    execution.output,
                    testCase.assertionValue,
                    testCase.expectedOutput,
                );
                results.push({
                    id: testCase.id,
                    description: testCase.description,
                    passed: assertion.passed,
                    output: execution.output,
                    message: assertion.message,
                });
            } catch (err) {
                results.push({
                    id: testCase.id,
                    description: testCase.description,
                    passed: false,
                    output: null,
                    message: err instanceof Error ? err.message : 'Skill test failed',
                });
            }
        }

        const passedCount = results.filter((result) => result.passed).length;
        const evalScore = testCases.length === 0 ? 0 : passedCount / testCases.length;
        await prisma.skillDefinition.update({ where: { id }, data: { evalScore } });
        return {
            passed: testCases.length > 0 && passedCount === testCases.length,
            evalScore,
            results,
        };
    }

    async publishSkill(orgId: string, id: string, providerKey?: string | null) {
        const skill = await this.requireSkill(orgId, id);
        for (const step of skill.steps) {
            if (step.programId) {
                const program = await prisma.promptProgram.findFirst({
                    where: { id: step.programId, orgId },
                    select: { status: true },
                });
                if (program?.status !== 'PUBLISHED') {
                    throw new Error('Every Program referenced in a Skill must be published before the Skill can be published.');
                }
            }
        }

        const testRun = await this.runTests(orgId, id, providerKey);
        if (!testRun.passed || testRun.evalScore < 0.6) {
            throw new Error('Skill cannot be published until all tests pass and eval score is at least 0.6.');
        }

        const published = await prisma.skillDefinition.update({
            where: { id },
            data: { status: 'PUBLISHED', evalScore: testRun.evalScore },
            include: { steps: { orderBy: { order: 'asc' } } },
        });
        registerLixSkillCapability(published);
        return published;
    }

    async requireSkill(orgId: string, id: string) {
        const skill = await this.getSkill(orgId, id);
        if (!skill) throw new Error('Skill definition not found');
        return skill;
    }

    private async executeStep(params: {
        orgId: string;
        step: Awaited<ReturnType<SkillForgeService['requireSkill']>>['steps'][number];
        input: JsonRecord;
        providerKey?: string | null;
        executionContext?: SkillExecutionContext;
        renderOnlyPrograms?: boolean;
    }): Promise<unknown> {
        switch (params.step.type) {
            case StepType.PROGRAM:
                return await this.executeProgramStep(params);
            case StepType.CAPABILITY:
                return await this.executeCapabilityStep(params);
            case StepType.HUMAN_APPROVAL:
                return { waitingForApproval: true, config: params.step.humanApprovalConfig };
            case StepType.BRANCH:
            case StepType.LOOP:
                return { skipped: true, reason: `${params.step.type.toLowerCase()} steps are declared but not expanded in Phase 1.` };
        }
    }

    private async executeProgramStep(params: {
        orgId: string;
        step: Awaited<ReturnType<SkillForgeService['requireSkill']>>['steps'][number];
        input: JsonRecord;
        providerKey?: string | null;
        renderOnlyPrograms?: boolean;
    }) {
        if (!params.step.programId) throw new Error('Program step is missing programId');
        const program = await prisma.promptProgram.findFirst({
            where: { id: params.step.programId, orgId: params.orgId },
        });
        if (!program) throw new Error('Program step references an unavailable Program');
        const variables = normalizeVariables(program.variables);
        const mergedInput = withVariableDefaults(variables, params.input);
        const missingVariables = validateRequiredVariables(variables, mergedInput);
        if (missingVariables.length > 0) {
            throw new Error(`Missing required variables: ${missingVariables.join(', ')}`);
        }
        const renderedPrompt = renderTemplate(program.template, mergedInput);
        if (params.renderOnlyPrograms) {
            return { text: renderedPrompt, renderedPrompt };
        }
        const completion = await this.providerService.complete({
            orgId: params.orgId,
            prompt: renderedPrompt,
            providerKey: params.providerKey,
            runId: `lix-skill-${params.step.skillId}-${params.step.order}-${Date.now()}`,
        });
        return {
            text: completion.text,
            renderedPrompt,
            providerKey: completion.providerKey,
            model: completion.model,
        };
    }

    private async executeCapabilityStep(params: {
        orgId: string;
        step: Awaited<ReturnType<SkillForgeService['requireSkill']>>['steps'][number];
        input: JsonRecord;
        executionContext?: SkillExecutionContext;
    }) {
        if (!params.step.capabilityName) throw new Error('Capability step is missing capabilityName');
        if (!params.executionContext?.capabilityContext) {
            throw new Error('Capability steps require an agent execution context.');
        }
        const result = await this.capabilityExecutor.execute({
            id: `lix-step-${params.step.id}`,
            name: params.step.capabilityName,
            input: params.input,
            orgId: params.orgId,
            taskId: params.executionContext.taskId,
            agentRole: params.executionContext.agentRole,
            sessionKey: params.executionContext.sessionKey,
            allowedSkills: params.executionContext.allowedSkills,
            workspaceRootId: 'workspace',
        }, params.executionContext.capabilityContext);
        if (!result.ok) {
            throw new Error(result.error?.message ?? result.safeMessage ?? 'Capability step failed');
        }
        return result.output ?? {};
    }

    private async validateSkillInput(orgId: string, input: SkillDefinitionInput): Promise<void> {
        if (!input.name?.trim()) throw new Error('name is required');
        if (!input.description?.trim()) throw new Error('description is required');
        if (!/^[a-z0-9][a-z0-9-_.]{1,80}$/i.test(input.name)) {
            throw new Error('name must be 2-81 characters and contain only letters, digits, hyphens, underscores, or dots');
        }
        const orders = new Set<number>();
        for (const step of input.steps ?? []) {
            if (orders.has(step.order)) throw new Error(`Duplicate step order ${step.order}`);
            orders.add(step.order);
            if (step.type === 'program') {
                if (!step.programId) throw new Error(`Step ${step.order} is missing programId`);
                const program = await prisma.promptProgram.findFirst({ where: { id: step.programId, orgId } });
                if (!program) throw new Error(`Step ${step.order} references an unavailable Program`);
            }
            if (step.type === 'capability' && !step.capabilityName) {
                throw new Error(`Step ${step.order} is missing capabilityName`);
            }
            if (step.capabilityName && !taskCapabilityRegistry.get(step.capabilityName)) {
                throw new Error(`Unknown capability: ${step.capabilityName}`);
            }
        }
    }
}

export function normalizeSkillTestCases(value: unknown): SkillTestCase[] {
    return Array.isArray(value) ? value.filter(isSkillTestCase) : [];
}

function toStepCreateInput(step: SkillStepInput): Prisma.SkillStepCreateWithoutSkillInput {
    return {
        order: step.order,
        type: toStepType(step.type),
        program: step.programId ? { connect: { id: step.programId } } : undefined,
        capabilityName: step.capabilityName ?? null,
        inputMapping: (step.inputMapping ?? {}) as Prisma.InputJsonValue,
        outputMapping: (step.outputMapping ?? {}) as Prisma.InputJsonValue,
        condition: step.condition ?? null,
        humanApprovalConfig: step.humanApprovalConfig ? step.humanApprovalConfig as Prisma.InputJsonValue : undefined,
    };
}

function toStepType(type: SkillStepInput['type']): StepType {
    switch (type) {
        case 'program':
            return StepType.PROGRAM;
        case 'capability':
            return StepType.CAPABILITY;
        case 'branch':
            return StepType.BRANCH;
        case 'loop':
            return StepType.LOOP;
        case 'human_approval':
            return StepType.HUMAN_APPROVAL;
    }
}

function asRecord(value: unknown): JsonRecord {
    return isJsonRecord(value) ? value : {};
}

function asRecordOrNull(value: unknown): JsonRecord | null {
    return isJsonRecord(value) ? value : null;
}

function asStringMap(value: unknown): Record<string, string> {
    if (!isJsonRecord(value)) return {};
    return Object.entries(value).reduce<Record<string, string>>((acc, [key, mappedValue]) => {
        if (typeof mappedValue === 'string') acc[key] = mappedValue;
        return acc;
    }, {});
}

function writeStepState(steps: JsonRecord, order: number, value: unknown): void {
    steps[String(order)] = value;
}

function isSkillTestCase(value: unknown): value is SkillTestCase {
    if (!isJsonRecord(value)) return false;
    return (
        typeof value.id === 'string' &&
        typeof value.description === 'string' &&
        isJsonRecord(value.input) &&
        ['contains', 'matches_regex', 'json_schema', 'llm_judge', 'exact'].includes(String(value.assertion)) &&
        typeof value.assertionValue === 'string'
    );
}
