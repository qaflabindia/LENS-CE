import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const keyFile = process.env.LENS_LLM_KEY_FILE;
if (!keyFile) throw new Error('LENS_LLM_KEY_FILE is required.');

const match = readFileSync(keyFile, 'utf8').match(/sk-ant-[A-Za-z0-9_-]+/);
if (!match) throw new Error('No Anthropic API key was found in LENS_LLM_KEY_FILE.');

const serverRoot = fileURLToPath(new URL('..', import.meta.url));
const result = spawnSync(
    'npm',
    [
        'run',
        'test:integration',
        '--',
        'src/agents/__integration__/agent-persistence-flow.integration.test.ts',
        '--maxWorkers=1',
    ],
    {
        cwd: serverRoot,
        env: {
            ...process.env,
            ANTHROPIC_API_KEY: match[0],
            LENS_LIVE_LLM: '1',
        },
        stdio: 'inherit',
    },
);

process.exit(result.status ?? 1);
