import { describe, expect, it } from 'vitest';
import type { JsonSchemaObject } from './capability.types.js';
import { coerceToolInput } from './capability-input-coercer.js';

const fileSchema: JsonSchemaObject = {
    type: 'object',
    properties: {
        filePath: { type: 'string' },
        content: { type: 'string' },
    },
    required: ['filePath', 'content'],
    additionalProperties: false,
};

describe('coerceToolInput file path normalization', () => {
    it('normalizes the common path alias when filePath is required', () => {
        expect(coerceToolInput(fileSchema, {
            path: 'inspect_files.py',
            content: 'print("ok")',
        })).toEqual({
            ok: true,
            input: {
                filePath: 'inspect_files.py',
                content: 'print("ok")',
            },
        });
    });

    it('keeps an explicit filePath authoritative', () => {
        expect(coerceToolInput(fileSchema, {
            path: 'wrong.py',
            filePath: 'inspect_files.py',
            content: 'print("ok")',
        })).toEqual({
            ok: true,
            input: {
                filePath: 'inspect_files.py',
                content: 'print("ok")',
            },
        });
    });

    it.each(['file_path', 'filename', 'fileName', 'scriptPath', 'script_path'])(
        'normalizes the %s path alias',
        (alias) => {
            expect(coerceToolInput(fileSchema, {
                [alias]: 'inspect_files.py',
                content: 'print("ok")',
            })).toEqual({
                ok: true,
                input: {
                    filePath: 'inspect_files.py',
                    content: 'print("ok")',
                },
            });
        },
    );

    it('generates a deterministic script path when the model supplies only content', () => {
        const first = coerceToolInput(fileSchema, { content: 'print("ok")' });
        const second = coerceToolInput(fileSchema, { content: 'print("ok")' });

        expect(first).toEqual(second);
        expect(first).toMatchObject({
            ok: true,
            input: {
                filePath: expect.stringMatching(/^lens_generated_[a-f0-9]{12}\.py$/),
            },
        });
    });
});
