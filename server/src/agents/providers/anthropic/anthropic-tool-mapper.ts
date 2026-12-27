import type { AgentCapability, JsonSchemaObject } from '../../capabilities/capability.types.js';

export interface AnthropicToolSchema {
    name: string;
    description: string;
    input_schema: JsonSchemaObject & {
        type: 'object';
        properties: Record<string, JsonSchemaObject>;
    };
}

const normalizeSchema = (schema: JsonSchemaObject): JsonSchemaObject => {
    const normalized: JsonSchemaObject = {
        ...schema,
        type: schema.type || 'object',
    };

    if (normalized.type === 'object') {
        normalized.properties = normalized.properties || {};
        normalized.additionalProperties = normalized.additionalProperties ?? false;
    }

    if (normalized.properties) {
        normalized.properties = Object.fromEntries(
            Object.entries(normalized.properties).map(([key, value]) => [key, normalizeSchema(value)]),
        );
    }

    if (normalized.items) {
        normalized.items = normalizeSchema(normalized.items);
    }

    return normalized;
};

export const toAnthropicTool = (capability: AgentCapability): AnthropicToolSchema => ({
    name: capability.name,
    description: capability.description,
    input_schema: {
        ...normalizeSchema(capability.inputSchema),
        type: 'object',
        properties: normalizeSchema(capability.inputSchema).properties || {},
    },
});

export const mapCapabilitiesToAnthropicTools = (capabilities: AgentCapability[]): AnthropicToolSchema[] => {
    const tools = capabilities.map(toAnthropicTool);
    // Mark the last tool with cache_control so Anthropic caches the entire tool
    // set server-side. Subsequent turns with an identical tool list pay only for
    // the delta (new messages) rather than re-encoding all schemas.
    if (tools.length > 0) {
        (tools[tools.length - 1] as AnthropicToolSchema & { cache_control?: { type: 'ephemeral' } })
            .cache_control = { type: 'ephemeral' };
    }
    return tools;
};
