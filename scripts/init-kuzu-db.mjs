#!/usr/bin/env node
/**
 * Host-side Kuzu DB initializer.
 * Creates the schema for an org's Kuzu DB so the Kuzu Explorer can open it
 * immediately after seeding, without waiting for an agent task.
 *
 * Must run on the HOST (macOS/Linux), not inside the Docker container, because
 * the kuzu native binary is incompatible with the Docker image's Linux env.
 *
 * Usage: node scripts/init-kuzu-db.mjs <orgId> [dataDir]
 *   orgId   — UUID of the org to initialise
 *   dataDir — path to kuzu root (default: ./server/data/kuzu)
 */

import { mkdirSync } from 'fs';
import { join, resolve } from 'path';
import { fileURLToPath } from 'url';

const [, , orgId, dataDirArg] = process.argv;
if (!orgId) {
    console.error('Usage: node scripts/init-kuzu-db.mjs <orgId> [dataDir]');
    process.exit(1);
}

const root    = resolve(fileURLToPath(import.meta.url), '../../');
const dataDir = dataDirArg ? resolve(dataDirArg) : join(root, 'server/data/kuzu');
const dbPath  = join(dataDir, orgId);

mkdirSync(dbPath, { recursive: true });

const { Database, Connection } = await import(join(root, 'server/node_modules/kuzu/index.js'));

const db   = new Database(dbPath);
const conn = new Connection(db);

const DIMS = 1536;
const nodeTables = [
    `CREATE NODE TABLE IF NOT EXISTS Memory (
        id STRING, orgId STRING, content STRING, type STRING,
        confidence DOUBLE, embedding DOUBLE[${DIMS}], agentRole STRING,
        sourceSession STRING, createdAt STRING, accessCount INT64,
        PRIMARY KEY (id))`,
    `CREATE NODE TABLE IF NOT EXISTS Entity (
        id STRING, orgId STRING, name STRING, label STRING, description STRING,
        PRIMARY KEY (id))`,
    `CREATE NODE TABLE IF NOT EXISTS Community (
        id STRING, orgId STRING, level INT64, title STRING, summary STRING,
        weight DOUBLE, rank INT64, memberCount INT64, createdAt STRING,
        PRIMARY KEY (id))`,
    `CREATE NODE TABLE IF NOT EXISTS Session (
        id STRING, orgId STRING, agentRole STRING, startedAt STRING, endedAt STRING,
        PRIMARY KEY (id))`,
];
const relTables = [
    `CREATE REL TABLE IF NOT EXISTS REMEMBERED_IN    (FROM Memory TO Session)`,
    `CREATE REL TABLE IF NOT EXISTS HAS_ENTITY       (FROM Memory TO Entity)`,
    `CREATE REL TABLE IF NOT EXISTS SIMILAR          (FROM Memory TO Memory, score DOUBLE)`,
    `CREATE REL TABLE IF NOT EXISTS IN_COMMUNITY     (FROM Memory TO Community)`,
    `CREATE REL TABLE IF NOT EXISTS PARENT_COMMUNITY (FROM Community TO Community)`,
    `CREATE REL TABLE IF NOT EXISTS NEXT_MEMORY      (FROM Memory TO Memory)`,
];

for (const ddl of nodeTables) await conn.query(ddl);
for (const ddl of relTables)  await conn.query(ddl);

try {
    await conn.query('INSTALL fts');
    await conn.query('LOAD fts');
    for (const { table, name, cols } of [
        { table: 'Memory', name: 'memory_fts', cols: ['content'] },
        { table: 'Entity', name: 'entity_fts', cols: ['name', 'description'] },
    ]) {
        const colList = cols.map((c) => `'${c}'`).join(', ');
        try {
            await conn.query(`CALL CREATE_FTS_INDEX('${table}', '${name}', [${colList}])`);
        } catch (e) {
            if (!e?.message?.includes('already exists')) throw e;
        }
    }
} catch {
    // FTS extension unavailable — explorer still works for graph queries
}

db.close?.();
console.log(`Kuzu DB initialised: ${dbPath}`);
