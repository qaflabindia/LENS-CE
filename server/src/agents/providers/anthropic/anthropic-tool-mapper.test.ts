import { describe, expect, it } from 'vitest';
import { toAnthropicTool, mapCapabilitiesToAnthropicTools } from './anthropic-tool-mapper.js';
import type { AgentCapability } from '../../capabilities/capability.types.js';

const makeCapability = (overrides: Partial<AgentCapability> = {}): AgentCapability => ({
    name: 'test_tool',
    description: 'A test tool',
    inputSchema: {
        type: 'object',
        properties: {
            taskId: { type: 'string' },
        },
        required: ['taskId'],
    },
    allowedRoles: ['DOER'],
    riskLevel: 'READ',
    toolset: 'task',
    idempotent: false,
    mutatesTask: false,
    requiresHumanCheckpoint: false,
    ...overrides,
});

describe('toAnthropicTool', () => {
    it('maps capability name and description', () => {
        const tool = toAnthropicTool(makeCapability());
        expect(tool.name).toBe('test_tool');
        expect(tool.description).toBe('A test tool');
    });

    it('produces input_schema with type object', () => {
        const tool = toAnthropicTool(makeCapability());
        expect(tool.input_schema.type).toBe('object');
    });

    it('preserves required properties in input_schema', () => {
        const tool = toAnthropicTool(makeCapability());
        expect(tool.input_schema.properties).toHaveProperty('taskId');
        expect(tool.input_schema.properties.taskId).toMatchObject({ type: 'string' });
    });

    it('adds additionalProperties: false when schema type is object', () => {
        const tool = toAnthropicTool(makeCapability());
        expect(tool.input_schema.additionalProperties).toBe(false);
    });

    it('normalizes nested object properties recursively', () => {
        const tool = toAnthropicTool(makeCapability({
            inputSchema: {
                type: 'object',
                properties: {
                    meta: {
                        type: 'object',
                        properties: { key: { type: 'string' } },
                    },
                },
            },
        }));
        const meta = tool.input_schema.properties.meta as any;
        expect(meta.additionalProperties).toBe(false);
    });

    it('defaults schema type to object when missing', () => {
        const tool = toAnthropicTool(makeCapability({
            inputSchema: { properties: { x: { type: 'number' } } } as any,
        }));
        expect(tool.input_schema.type).toBe('object');
    });
});

describe('mapCapabilitiesToAnthropicTools', () => {
    it('maps an array of capabilities to tool schemas', () => {
        const caps = [
            makeCapability({ name: 'tool_a' }),
            makeCapability({ name: 'tool_b' }),
        ];
        const tools = mapCapabilitiesToAnthropicTools(caps);
        expect(tools).toHaveLength(2);
        expect(tools.map(t => t.name)).toEqual(['tool_a', 'tool_b']);
    });

    it('returns an empty array for an empty input', () => {
        expect(mapCapabilitiesToAnthropicTools([])).toEqual([]);
    });
});
