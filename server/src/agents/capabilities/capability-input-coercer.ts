/**
 * CapabilityInputCoercer
 *
 * Coerces and validates tool call inputs against a JSON schema before dispatch.
 * Mirrors Hermes model_tools.py line 503 — "coerce model tool args against
 * schema before dispatch."
 *
 * The LLM sometimes emits:
 *  - numbers as strings: "42" instead of 42
 *  - booleans as strings: "true" / "false"
 *  - extra whitespace in string values
 *  - missing optional fields (filled with defaults)
 *
 * This module fixes those issues silently so the handler always receives
 * well-typed input. Hard violations (wrong type that can't be coerced,
 * missing required field) are returned as CoercionError.
 */

import { createHash } from 'node:crypto';
import type { JsonSchemaObject } from './capability.types.js';

export interface CoercionResult {
    ok: true;
    input: Record<string, unknown>;
}

export interface CoercionError {
    ok: false;
    violations: string[];
}

export function coerceToolInput(
    schema: JsonSchemaObject,
    raw: Record<string, unknown>,
): CoercionResult | CoercionError {
    if (!schema.properties) {
        return { ok: true, input: raw };
    }

    const normalizedRaw = normalizeFieldAliases(schema, raw);
    const coerced: Record<string, unknown> = {};
    const violations: string[] = [];
    const requiredFields = new Set<string>(schema.required ?? []);

    for (const [key, propSchema] of Object.entries(schema.properties)) {
        const rawValue = normalizedRaw[key];

        if (rawValue === undefined || rawValue === null) {
            if (propSchema.default !== undefined) {
                coerced[key] = propSchema.default;
                continue;
            }
            if (requiredFields.has(key)) {
                violations.push(`Missing required field: "${key}"`);
            }
            continue;
        }

        const result = coerceValue(key, rawValue, propSchema);
        if (result.ok) {
            coerced[key] = result.value;
        } else {
            violations.push(result.violation);
        }
    }

    // Pass through any extra fields not in schema (unless additionalProperties is false).
    if (schema.additionalProperties !== false) {
        for (const key of Object.keys(normalizedRaw)) {
            if (!(key in coerced) && normalizedRaw[key] !== undefined) {
                coerced[key] = normalizedRaw[key];
            }
        }
    }

    if (violations.length > 0) {
        return { ok: false, violations };
    }

    return { ok: true, input: coerced };
}

function normalizeFieldAliases(
    schema: JsonSchemaObject,
    raw: Record<string, unknown>,
): Record<string, unknown> {
    if (!schema.properties?.filePath || schema.properties.path || raw.filePath !== undefined) {
        return raw;
    }

    const aliases = ['path', 'file_path', 'filename', 'fileName', 'scriptPath', 'script_path'];
    const alias = aliases.find((key) => typeof raw[key] === 'string');
    if (alias) {
        const normalized: Record<string, unknown> = { ...raw, filePath: raw[alias] };
        delete normalized[alias];
        return normalized;
    }

    if (schema.properties.content && typeof raw.content === 'string' && raw.encoding !== 'base64') {
        return { ...raw, filePath: generatedFilePath(raw.content) };
    }

    return raw;
}

function generatedFilePath(content: string): string {
    const trimmed = content.trim();
    const extension = /(^|\n)\s*(#!.*python|from\s+[A-Za-z0-9_.]+\s+import|import\s+[A-Za-z0-9_.]+|def\s+[A-Za-z_]|class\s+[A-Za-z_]|print\s*\(|if\s+__name__\s*==)/m.test(trimmed)
        ? 'py'
        : /(^|\n)\s*(import\s+.+\s+from\s+['"]|const\s+|let\s+|function\s+|module\.exports|require\s*\()/m.test(trimmed)
            ? 'js'
            : isJson(trimmed) ? 'json' : 'txt';
    const digest = createHash('sha256').update(content).digest('hex').slice(0, 12);
    return `lens_generated_${digest}.${extension}`;
}

function isJson(value: string): boolean {
    try {
        JSON.parse(value);
        return true;
    } catch {
        return false;
    }
}

interface CoerceValueOk   { ok: true;  value: unknown }
interface CoerceValueFail { ok: false; violation: string }

function coerceValue(
    key: string,
    value: unknown,
    schema: JsonSchemaObject,
): CoerceValueOk | CoerceValueFail {
    const type = schema.type;

    if (!type || type === 'null') {
        return { ok: true, value };
    }

    const targetType = Array.isArray(type) ? type[0] : type;

    switch (targetType) {
        case 'string': {
            if (typeof value === 'string') {
                const trimmed = value.trim();
                if (schema.minLength !== undefined && trimmed.length < schema.minLength) {
                    return { ok: false, violation: `"${key}" is shorter than minLength ${schema.minLength}` };
                }
                if (schema.maxLength !== undefined && trimmed.length > schema.maxLength) {
                    return { ok: false, violation: `"${key}" exceeds maxLength ${schema.maxLength}` };
                }
                if (schema.enum && !schema.enum.includes(trimmed)) {
                    return { ok: false, violation: `"${key}" value "${trimmed}" is not one of [${schema.enum.join(', ')}]` };
                }
                return { ok: true, value: trimmed };
            }
            if (typeof value === 'number' || typeof value === 'boolean') {
                return { ok: true, value: String(value) };
            }
            return { ok: false, violation: `"${key}" must be a string, got ${typeof value}` };
        }

        case 'number':
        case 'integer': {
            if (typeof value === 'number') {
                const n = targetType === 'integer' ? Math.trunc(value) : value;
                if (schema.minimum !== undefined && n < schema.minimum) {
                    return { ok: false, violation: `"${key}" is below minimum ${schema.minimum}` };
                }
                if (schema.maximum !== undefined && n > schema.maximum) {
                    return { ok: false, violation: `"${key}" exceeds maximum ${schema.maximum}` };
                }
                return { ok: true, value: n };
            }
            if (typeof value === 'string') {
                const parsed = targetType === 'integer' ? parseInt(value, 10) : parseFloat(value);
                if (!Number.isNaN(parsed)) {
                    return { ok: true, value: parsed };
                }
            }
            return { ok: false, violation: `"${key}" must be a number, got "${value}"` };
        }

        case 'boolean': {
            if (typeof value === 'boolean') return { ok: true, value };
            if (value === 'true' || value === '1') return { ok: true, value: true };
            if (value === 'false' || value === '0') return { ok: true, value: false };
            return { ok: false, violation: `"${key}" must be a boolean, got "${value}"` };
        }

        case 'array': {
            if (Array.isArray(value)) return { ok: true, value };
            if (typeof value === 'string') {
                try {
                    const parsed = JSON.parse(value);
                    if (Array.isArray(parsed)) return { ok: true, value: parsed };
                } catch { /* fall through */ }
            }
            return { ok: false, violation: `"${key}" must be an array` };
        }

        case 'object': {
            if (typeof value === 'object' && !Array.isArray(value)) return { ok: true, value };
            if (typeof value === 'string') {
                try {
                    const parsed = JSON.parse(value);
                    if (typeof parsed === 'object' && !Array.isArray(parsed)) {
                        return { ok: true, value: parsed };
                    }
                } catch { /* fall through */ }
            }
            return { ok: false, violation: `"${key}" must be an object` };
        }

        default:
            return { ok: true, value };
    }
}
