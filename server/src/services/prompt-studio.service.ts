import { Prisma, PromptStatus } from '@prisma/client';
import prisma from '../lib/prisma.js';
import type {
    JsonRecord,
    ProgramOutputFormat,
    ProgramTestCase,
    ProgramVariable,
    TestRunResult,
} from './intelligence-exchange.types.js';
import { isJsonRecord } from './intelligence-exchange.types.js';
import {
    assertOutput,
    renderTemplate,
    validateRequiredVariables,
    withVariableDefaults,
} from './intelligence-exchange-utils.js';
import { LixProviderService } from './lix-provider.service.js';

export interface PromptProgramInput {
    name: string;
    description: string;
    version?: string;
    template: string;
    variables?: ProgramVariable[];
    outputSchema?: JsonRecord;
    outputFormat?: ProgramOutputFormat;
    testCases?: ProgramTestCase[];
    composedFrom?: string[];
    tags?: string[];
    license?: string;
}

export interface PromptProgramUpdateInput extends Partial<PromptProgramInput> {
    status?: PromptStatus;
}

export class PromptStudioService {
    private readonly providerService = new LixProviderService();

    async listPrograms(orgId: string) {
        return await prisma.promptProgram.findMany({
            where: { orgId },
            orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
        });
    }

    async getProgram(orgId: string, id: string) {
        return await prisma.promptProgram.findFirst({ where: { id, orgId } });
    }

    async createProgram(orgId: string, authorDid: string, input: PromptProgramInput) {
        this.validateProgramInput(input);
        return await prisma.promptProgram.create({
            data: {
                orgId,
                authorDid,
                name: input.name,
                description: input.description,
                version: input.version ?? '1.0.0',
                template: input.template,
                variables: (input.variables ?? []) as unknown as Prisma.InputJsonValue,
                outputSchema: (input.outputSchema ?? { type: 'string' }) as Prisma.InputJsonValue,
                outputFormat: input.outputFormat ?? 'text',
                testCases: (input.testCases ?? []) as unknown as Prisma.InputJsonValue,
                composedFrom: input.composedFrom ?? [],
                tags: input.tags ?? [],
                license: input.license ?? 'platform-only',
            },
        });
    }

    async updateProgram(orgId: string, id: string, input: PromptProgramUpdateInput) {
        const existing = await this.requireProgram(orgId, id);
        const next = { ...existing, ...input };
        this.validateProgramInput({
            name: next.name,
            description: next.description,
            version: next.version,
            template: next.template,
            variables: normalizeVariables(next.variables),
            outputSchema: isJsonRecord(next.outputSchema) ? next.outputSchema : { type: 'string' },
            outputFormat: next.outputFormat as ProgramOutputFormat,
            testCases: normalizeTestCases(next.testCases),
            composedFrom: next.composedFrom,
            tags: next.tags,
            license: next.license,
        });

        return await prisma.promptProgram.update({
            where: { id },
            data: {
                name: input.name,
                description: input.description,
                version: input.version,
                status: input.status,
                template: input.template,
                variables: input.variables ? input.variables as unknown as Prisma.InputJsonValue : undefined,
                outputSchema: input.outputSchema ? input.outputSchema as Prisma.InputJsonValue : undefined,
                outputFormat: input.outputFormat,
                testCases: input.testCases ? input.testCases as unknown as Prisma.InputJsonValue : undefined,
                composedFrom: input.composedFrom,
                tags: input.tags,
                license: input.license,
            },
        });
    }

    async previewProgram(params: {
        orgId: string;
        id: string;
        input: JsonRecord;
        providerKey?: string | null;
        renderOnly?: boolean;
    }) {
        const program = await this.requireProgram(params.orgId, params.id);
        const variables = normalizeVariables(program.variables);
        const mergedInput = withVariableDefaults(variables, params.input);
        const missingVariables = validateRequiredVariables(variables, mergedInput);
        if (missingVariables.length > 0) {
            throw new Error(`Missing required variables: ${missingVariables.join(', ')}`);
        }
        const renderedPrompt = renderTemplate(program.template, mergedInput);
        if (params.renderOnly) {
            return {
                renderedPrompt,
                output: renderedPrompt,
                providerKey: null,
                model: null,
            };
        }

        const completion = await this.providerService.complete({
            orgId: params.orgId,
            prompt: renderedPrompt,
            providerKey: params.providerKey,
            runId: `lix-program-${program.id}-${Date.now()}`,
        });

        return {
            renderedPrompt,
            output: completion.text,
            providerKey: completion.providerKey,
            model: completion.model,
        };
    }

    async runTests(orgId: string, id: string, providerKey?: string | null): Promise<TestRunResult> {
        const program = await this.requireProgram(orgId, id);
        const testCases = normalizeTestCases(program.testCases);
        const results = [];

        for (const testCase of testCases) {
            try {
                const preview = await this.previewProgram({
                    orgId,
                    id,
                    input: testCase.input,
                    providerKey,
                    renderOnly: testCase.assertion !== 'llm_judge',
                });
                const assertion = assertOutput(
                    testCase.assertion,
                    preview.output,
                    testCase.assertionValue,
                    testCase.expectedOutput,
                );
                results.push({
                    id: testCase.id,
                    description: testCase.description,
                    passed: assertion.passed,
                    output: preview.output,
                    message: assertion.message,
                });
            } catch (err) {
                results.push({
                    id: testCase.id,
                    description: testCase.description,
                    passed: false,
                    output: null,
                    message: err instanceof Error ? err.message : 'Test failed',
                });
            }
        }

        const passedCount = results.filter((result) => result.passed).length;
        const evalScore = testCases.length === 0 ? 0 : passedCount / testCases.length;
        await prisma.promptProgram.update({ where: { id }, data: { evalScore } });

        return {
            passed: testCases.length > 0 && passedCount === testCases.length,
            evalScore,
            results,
        };
    }

    async publishProgram(orgId: string, id: string, providerKey?: string | null) {
        const testRun = await this.runTests(orgId, id, providerKey);
        if (!testRun.passed || testRun.evalScore < 0.6) {
            throw new Error('Program cannot be published until all tests pass and eval score is at least 0.6.');
        }
        return await prisma.promptProgram.update({
            where: { id },
            data: { status: 'PUBLISHED', evalScore: testRun.evalScore },
        });
    }

    async requireProgram(orgId: string, id: string) {
        const program = await this.getProgram(orgId, id);
        if (!program) throw new Error('Program not found');
        return program;
    }

    private validateProgramInput(input: PromptProgramInput): void {
        if (!input.name?.trim()) throw new Error('name is required');
        if (!input.description?.trim()) throw new Error('description is required');
        if (!input.template?.trim()) throw new Error('template is required');
        if (!/^[a-z0-9][a-z0-9-_.]{1,80}$/i.test(input.name)) {
            throw new Error('name must be 2-81 characters and contain only letters, digits, hyphens, underscores, or dots');
        }
    }
}

export function normalizeVariables(value: unknown): ProgramVariable[] {
    return Array.isArray(value)
        ? value.filter(isProgramVariable)
        : [];
}

export function normalizeTestCases(value: unknown): ProgramTestCase[] {
    return Array.isArray(value)
        ? value.filter(isProgramTestCase)
        : [];
}

function isProgramVariable(value: unknown): value is ProgramVariable {
    if (!isJsonRecord(value)) return false;
    return (
        typeof value.name === 'string' &&
        ['string', 'number', 'boolean', 'array', 'object'].includes(String(value.type)) &&
        typeof value.required === 'boolean' &&
        typeof value.description === 'string'
    );
}

function isProgramTestCase(value: unknown): value is ProgramTestCase {
    if (!isJsonRecord(value)) return false;
    return (
        typeof value.id === 'string' &&
        typeof value.description === 'string' &&
        isJsonRecord(value.input) &&
        ['contains', 'matches_regex', 'json_schema', 'llm_judge', 'exact'].includes(String(value.assertion)) &&
        typeof value.assertionValue === 'string'
    );
}
