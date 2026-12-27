import { CAPABILITY_NAMES } from '../constants.js';
import type { AgentCapability, JsonSchemaObject } from './capability.types.js';

const objectSchema = (
    properties: Record<string, JsonSchemaObject>,
    required: string[] = [],
): JsonSchemaObject => ({
    type: 'object',
    properties,
    required,
    additionalProperties: false,
});

const optionalString = (description: string): JsonSchemaObject => ({
    type: 'string',
    description,
});

export const SKILL_CAPABILITIES: AgentCapability[] = [
    {
        name: CAPABILITY_NAMES.SKILLS_LIST,
        description: 'List available domain skills. Returns skill names and descriptions. Call this to discover specialized procedures before starting work on an unfamiliar task type.',
        inputSchema: objectSchema({}),
        allowedRoles: ['RECEIVER', 'DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'skills',
    },
    {
        name: CAPABILITY_NAMES.SKILL_VIEW,
        description: 'Load the full procedure of a named skill. Call this after skills_list to read the complete instructions for a specific skill before executing a specialized task.',
        inputSchema: objectSchema(
            {
                name: {
                    type: 'string',
                    description: 'Skill name as returned by skills_list (e.g. "document-review", "data-entry").',
                },
            },
            ['name'],
        ),
        allowedRoles: ['RECEIVER', 'DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'skills',
    },
    {
        name: CAPABILITY_NAMES.SKILL_MANAGE,
        description: 'Create, patch, edit, or delete a domain skill. Use this to capture reusable execution patterns or improve existing procedures based on task experience.',
        inputSchema: objectSchema(
            {
                action: {
                    type: 'string',
                    enum: ['create', 'patch', 'edit', 'delete'],
                    description: '"create" — new skill from full SKILL.md content. "patch" — targeted find-and-replace (preferred for small fixes). "edit" — full rewrite. "delete" — archive (recoverable).',
                },
                name: {
                    type: 'string',
                    description: 'Skill name. Lowercase letters, digits, hyphens, underscores, dots. Max 64 chars.',
                },
                content: optionalString('Full SKILL.md text including frontmatter (--- block). Required for create and edit.'),
                old_string: optionalString('Exact text to replace. Required for patch.'),
                new_string: optionalString('Replacement text. Required for patch.'),
                replace_all: {
                    type: 'boolean',
                    description: 'Replace all occurrences when patching (default false).',
                },
            },
            ['action', 'name'],
        ),
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'skills',
    },
];
