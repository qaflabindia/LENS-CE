import type { AgentRole } from '../agents/types.js';
import type { CapabilityExecutionContext } from '../agents/capabilities/capability.types.js';

export type JsonRecord = Record<string, unknown>;

export type ProgramVariableType = 'string' | 'number' | 'boolean' | 'array' | 'object';
export type ProgramOutputFormat = 'text' | 'json' | 'markdown' | 'structured';
export type ProgramAssertion = 'contains' | 'matches_regex' | 'json_schema' | 'llm_judge' | 'exact';
export type SkillStepType = 'program' | 'capability' | 'branch' | 'loop' | 'human_approval';
export type SkillStepRole = 'primary' | 'support' | 'fallback';

export interface ProgramVariable {
    name: string;
    type: ProgramVariableType;
    required: boolean;
    description: string;
    default?: unknown;
    example?: unknown;
}

export interface ProgramTestCase {
    id: string;
    description: string;
    input: JsonRecord;
    expectedOutput?: string;
    assertion: ProgramAssertion;
    assertionValue: string;
}

export interface SkillTestCase {
    id: string;
    description: string;
    input: JsonRecord;
    expectedOutput?: unknown;
    assertion: ProgramAssertion;
    assertionValue: string;
}

export interface SkillStepInput {
    order: number;
    type: SkillStepType;
    programId?: string | null;
    capabilityName?: string | null;
    inputMapping?: Record<string, string>;
    outputMapping?: Record<string, string>;
    condition?: string | null;
    humanApprovalConfig?: JsonRecord | null;
}

export interface SkillExecutionContext {
    orgId: string;
    taskId: string;
    agentRole: AgentRole;
    sessionKey?: string | null;
    allowedSkills?: string[] | null;
    capabilityContext?: CapabilityExecutionContext;
}

export interface AssertionResult {
    passed: boolean;
    message: string;
}

export interface TestCaseResult {
    id: string;
    description: string;
    passed: boolean;
    output: unknown;
    message: string;
}

export interface TestRunResult {
    passed: boolean;
    evalScore: number;
    results: TestCaseResult[];
}

export function isJsonRecord(value: unknown): value is JsonRecord {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
