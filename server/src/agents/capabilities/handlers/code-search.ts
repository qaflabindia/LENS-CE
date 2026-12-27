import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { resolveWorkspaceRoot, resolveExistingPathWithin, workspacePathGuard } from './shared-paths.js';

interface SearchMatch {
    file: string;
    line: number;
    text: string;
}

const MAX_MATCHES = 60;
const MAX_FILE_BYTES = 256 * 1024;

async function searchDir(
    dir: string,
    root: string,
    pattern: RegExp,
    fileFilter: RegExp | null,
    results: SearchMatch[],
): Promise<void> {
    if (results.length >= MAX_MATCHES) return;

    let items: import('node:fs').Dirent[];
    try {
        items = await readdir(dir, { withFileTypes: true });
    } catch {
        return;
    }

    for (const item of items) {
        if (results.length >= MAX_MATCHES) break;
        if (item.name.startsWith('.')) continue;

        const full = path.join(dir, item.name);

        if (item.isDirectory()) {
            await searchDir(full, root, pattern, fileFilter, results);
        } else if (item.isFile()) {
            if (fileFilter && !fileFilter.test(item.name)) continue;

            let fileSize: number;
            try {
                fileSize = (await stat(full)).size;
            } catch {
                continue;
            }
            if (fileSize > MAX_FILE_BYTES) continue;

            let content: string;
            try {
                content = await readFile(full, 'utf-8');
            } catch {
                continue;
            }

            const relFile = path.relative(root, full);
            const lines = content.split('\n');
            for (let i = 0; i < lines.length && results.length < MAX_MATCHES; i++) {
                if (pattern.test(lines[i])) {
                    results.push({ file: relFile, line: i + 1, text: lines[i].trim().slice(0, 200) });
                }
            }
        }
    }
}

registerCapability(
    {
        name: 'code_search',
        description: 'Searches for text or patterns across files in the agent workspace root. Returns matching lines with file path and line number. Useful for finding where something is defined, used, or referenced.',
        inputSchema: {
            type: 'object',
            properties: {
                query: {
                    type: 'string',
                    description: 'Text or regex pattern to search for.',
                },
                directory: {
                    type: 'string',
                    description: 'Directory to search in, relative to the workspace root. Defaults to the workspace root.',
                    default: '',
                },
                filePattern: {
                    type: 'string',
                    description: 'Optional filename extension filter (e.g. "*.py" or "*.ts"). Matches the filename only.',
                },
                caseSensitive: {
                    type: 'boolean',
                    description: 'Whether the search is case-sensitive. Defaults to false.',
                    default: false,
                },
                isRegex: {
                    type: 'boolean',
                    description: 'Treat query as a regular expression. Defaults to false (plain text search).',
                    default: false,
                },
            },
            required: ['query'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        observedContent: true,
        inputGuard: workspacePathGuard('directory'),
        toolset: 'coding',
        maxOutputChars: 8000,
    },
    async (call) => {
        const {
            query,
            directory = '',
            filePattern,
            caseSensitive = false,
            isRegex = false,
        } = call.input as {
            query: string;
            directory?: string;
            filePattern?: string;
            caseSensitive?: boolean;
            isRegex?: boolean;
        };

        let searchPattern: RegExp;
        try {
            const flags = caseSensitive ? '' : 'i';
            const raw = isRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            searchPattern = new RegExp(raw, flags);
        } catch {
            return fail('Invalid regular expression.', 'INVALID_INPUT', false);
        }

        let fileFilter: RegExp | null = null;
        if (filePattern) {
            const escaped = filePattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
            fileFilter = new RegExp(escaped + '$', 'i');
        }

        const results: SearchMatch[] = [];
        const workspaceRoot = await resolveWorkspaceRoot(call.workspaceRootId, call.orgId, call.workspaceUserId ?? undefined);
        const target = await resolveExistingPathWithin(workspaceRoot, directory);
        if (!target) {
            return fail('Path traversal not allowed.', 'INVALID_INPUT', false);
        }
        await searchDir(target, workspaceRoot, searchPattern, fileFilter, results);

        return ok({
            query,
            directory: path.relative(workspaceRoot, target) || '.',
            totalMatches: results.length,
            truncated: results.length >= MAX_MATCHES,
            matches: results,
        });
    },
);
