import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

type PgClient = InstanceType<typeof pg.Client>;

export const SERVER_DIR = fileURLToPath(new URL('../..', import.meta.url));

function quoteIdent(name: string): string {
    return `"${name.replace(/"/g, '""')}"`;
}

async function withClient<T>(url: string, fn: (client: PgClient) => Promise<T>): Promise<T> {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
        return await fn(client);
    } finally {
        await client.end();
    }
}

export type DatabaseState = 'created' | 'recreated' | 'existing';

/**
 * Makes sure the benchmark database exists on the same Postgres server as the
 * development database. Connects through the source URL (the server's existing
 * database) only to issue CREATE/DROP DATABASE for the benchmark's own name.
 */
export async function ensureDatabase(
    sourceUrl: string,
    name: string,
    options: { fresh: boolean; sourceName: string; allowDevDb: boolean },
): Promise<DatabaseState> {
    if (name === options.sourceName && !options.allowDevDb) {
        throw new Error(
            `Refusing to use "${name}": it is the DATABASE_URL database. ` +
            'The benchmark writes organisations, tasks and event rows; use --database lens_bench (default) or pass --allow-dev-db.',
        );
    }
    if (name === options.sourceName) return 'existing';

    return withClient(sourceUrl, async (client) => {
        const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
        const exists = (found.rowCount ?? 0) > 0;
        if (exists && options.fresh) {
            await client.query(`DROP DATABASE ${quoteIdent(name)} WITH (FORCE)`);
        }
        if (!exists || options.fresh) {
            await client.query(`CREATE DATABASE ${quoteIdent(name)}`);
            return exists ? 'recreated' : 'created';
        }
        return 'existing';
    });
}

export async function dropDatabase(sourceUrl: string, name: string, sourceName: string): Promise<void> {
    if (name === sourceName) return;
    await withClient(sourceUrl, async (client) => {
        await client.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`);
    });
}

/**
 * Every schema line tagged with its enclosing block, whitespace collapsed and sorted, so a
 * re-aligned or re-ordered file compares equal while an added, removed or changed
 * field, index or model does not.
 */
export function schemaFingerprint(text: string): string[] {
    const lines: string[] = [];
    let block = '';
    for (const raw of text.split('\n')) {
        const line = raw.replace(/\s+/g, ' ').trim();
        if (!line) continue;
        const header = /^(model|enum|type|view|generator|datasource) (\w+)/.exec(line);
        if (header) block = `${header[1]} ${header[2]}`;
        lines.push(`${block}: ${line}`);
        if (line === '}') block = '';
    }
    return lines.sort();
}

export function assertGeneratedClientMatchesSchema(): void {
    const schemaPath = path.join(SERVER_DIR, 'prisma', 'schema.prisma');
    const generatedPath = path.join(SERVER_DIR, 'node_modules', '.prisma', 'client', 'schema.prisma');
    if (!existsSync(generatedPath)) {
        throw new Error('The Prisma client has not been generated (node_modules/.prisma/client/schema.prisma is missing). Run prisma generate first.');
    }
    const expected = schemaFingerprint(readFileSync(schemaPath, 'utf8'));
    const generated = schemaFingerprint(readFileSync(generatedPath, 'utf8'));
    const same = expected.length === generated.length && expected.every((line, index) => line === generated[index]);
    if (!same) {
        throw new Error(
            'prisma/schema.prisma at this commit differs (beyond formatting and ordering) from the generated Prisma client in node_modules. ' +
            'Run "node node_modules/prisma/build/index.js generate" for this commit (note: node_modules is shared if it is symlinked) and retry.',
        );
    }
}

export function migrateDeploy(databaseUrl: string): Promise<void> {
    const prismaBin = path.join(SERVER_DIR, 'node_modules', 'prisma', 'build', 'index.js');
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [prismaBin, 'migrate', 'deploy', '--schema', path.join(SERVER_DIR, 'prisma', 'schema.prisma')], {
            cwd: SERVER_DIR,
            env: { ...process.env, DATABASE_URL: databaseUrl },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let output = '';
        child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
        child.stderr.on('data', (chunk: Buffer) => { output += chunk.toString(); });
        child.on('error', reject);
        child.on('exit', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`prisma migrate deploy failed (exit ${code}):\n${output.split('\n').slice(-25).join('\n')}`));
        });
    });
}
