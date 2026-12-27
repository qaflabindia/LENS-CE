import type { JsonSchemaObject } from '../agents/capabilities/capability.types.js';
import type { AssertionResult, JsonRecord, ProgramAssertion } from './intelligence-exchange.types.js';
import { isJsonRecord } from './intelligence-exchange.types.js';

export function readPath(source: unknown, path: string): unknown {
    const normalized = path.trim().replace(/^\$\./, '');
    if (!normalized) return source;
    return normalized.split('.').reduce<unknown>((acc, segment) => {
        if (acc == null) return undefined;
        if (Array.isArray(acc)) {
            const index = Number(segment);
            return Number.isInteger(index) ? acc[index] : undefined;
        }
        if (typeof acc === 'object') {
            return (acc as JsonRecord)[segment];
        }
        return undefined;
    }, source);
}

export function writePath(target: JsonRecord, path: string, value: unknown): void {
    const parts = path.trim().replace(/^\$\./, '').split('.').filter(Boolean);
    if (parts.length === 0) return;
    let cursor: JsonRecord = target;
    for (const part of parts.slice(0, -1)) {
        const existing = cursor[part];
        if (!isJsonRecord(existing)) {
            cursor[part] = {};
        }
        cursor = cursor[part] as JsonRecord;
    }
    cursor[parts[parts.length - 1]] = value;
}

export function applyInputMapping(
    mapping: Record<string, string> | null | undefined,
    state: JsonRecord,
): JsonRecord {
    if (!mapping || Object.keys(mapping).length === 0) return { ...state.input as JsonRecord };
    const mapped: JsonRecord = {};
    for (const [targetPath, sourcePath] of Object.entries(mapping)) {
        writePath(mapped, targetPath, readPath(state, sourcePath));
    }
    return mapped;
}

export function applyOutputMapping(
    mapping: Record<string, string> | null | undefined,
    accumulator: JsonRecord,
    stepOutput: unknown,
    order: number,
): void {
    if (!mapping || Object.keys(mapping).length === 0) {
        writePath(accumulator, `steps.${order}`, stepOutput);
        writePath(accumulator, 'last', stepOutput);
        return;
    }
    for (const [sourcePath, targetPath] of Object.entries(mapping)) {
        writePath(accumulator, targetPath, readPath(stepOutput, sourcePath));
    }
    writePath(accumulator, 'last', stepOutput);
}

export function renderTemplate(template: string, input: JsonRecord): string {
    return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, variable: string) => {
        const value = readPath(input, variable);
        if (value == null) return '';
        if (typeof value === 'string') return value;
        return JSON.stringify(value);
    });
}

export function validateRequiredVariables(
    variables: Array<{ name: string; required: boolean; default?: unknown }>,
    input: JsonRecord,
): string[] {
    return variables
        .filter((variable) => variable.required && readPath(input, variable.name) == null && variable.default == null)
        .map((variable) => variable.name);
}

export function withVariableDefaults(
    variables: Array<{ name: string; default?: unknown }>,
    input: JsonRecord,
): JsonRecord {
    const merged: JsonRecord = { ...input };
    for (const variable of variables) {
        if (readPath(merged, variable.name) == null && variable.default !== undefined) {
            writePath(merged, variable.name, variable.default);
        }
    }
    return merged;
}

export function assertOutput(
    assertion: ProgramAssertion,
    output: unknown,
    assertionValue: string,
    expectedOutput?: unknown,
): AssertionResult {
    const text = typeof output === 'string' ? output : JSON.stringify(output);
    switch (assertion) {
        case 'contains':
        case 'llm_judge':
            return {
                passed: text.includes(assertionValue),
                message: text.includes(assertionValue)
                    ? 'Output contains the expected value.'
                    : `Output did not contain "${assertionValue}".`,
            };
        case 'matches_regex': {
            const passed = new RegExp(assertionValue).test(text);
            return {
                passed,
                message: passed ? 'Output matched the regex.' : `Output did not match /${assertionValue}/.`,
            };
        }
        case 'exact': {
            const expected = expectedOutput ?? assertionValue;
            const expectedText = typeof expected === 'string' ? expected : JSON.stringify(expected);
            const passed = text.trim() === expectedText.trim();
            return {
                passed,
                message: passed ? 'Output matched exactly.' : 'Output differed from the expected value.',
            };
        }
        case 'json_schema':
            return assertJsonSchema(output, assertionValue);
    }
}

function assertJsonSchema(output: unknown, assertionValue: string): AssertionResult {
    let parsedOutput = output;
    if (typeof output === 'string') {
        try {
            parsedOutput = JSON.parse(output);
        } catch {
            return { passed: false, message: 'Output is not valid JSON.' };
        }
    }

    try {
        const schema = JSON.parse(assertionValue) as JsonSchemaObject;
        const violations = validateJsonSchema(parsedOutput, schema);
        return {
            passed: violations.length === 0,
            message: violations.length === 0 ? 'Output satisfied the JSON schema.' : violations.join('; '),
        };
    } catch {
        return { passed: false, message: 'Assertion value is not a valid JSON schema.' };
    }
}

export function validateJsonSchema(value: unknown, schema: JsonSchemaObject, path = '$'): string[] {
    const violations: string[] = [];
    const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
    if (type && !matchesType(value, type)) {
        violations.push(`${path} must be ${type}`);
        return violations;
    }
    if (schema.required && isJsonRecord(value)) {
        for (const field of schema.required) {
            if (value[field] === undefined) violations.push(`${path}.${field} is required`);
        }
    }
    if (schema.properties && isJsonRecord(value)) {
        for (const [field, childSchema] of Object.entries(schema.properties)) {
            if (value[field] !== undefined) {
                violations.push(...validateJsonSchema(value[field], childSchema, `${path}.${field}`));
            }
        }
    }
    return violations;
}

function matchesType(value: unknown, type: string): boolean {
    switch (type) {
        case 'string':
            return typeof value === 'string';
        case 'number':
        case 'integer':
            return typeof value === 'number' && Number.isFinite(value) && (type === 'number' || Number.isInteger(value));
        case 'boolean':
            return typeof value === 'boolean';
        case 'object':
            return isJsonRecord(value);
        case 'array':
            return Array.isArray(value);
        case 'null':
            return value === null;
        default:
            return true;
    }
}
