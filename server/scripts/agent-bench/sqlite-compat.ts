import Module, { createRequire } from 'node:module';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { SERVER_DIR } from './db.js';

type Row = Record<string, unknown>;

interface CompatStatement {
    readonly reader: boolean;
    all(...params: unknown[]): Row[];
    run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
}

export interface CompatDatabase {
    prepare(sql: string): CompatStatement;
    pragma(source: string): Row[];
    exec(sql: string): void;
    close(): void;
}

export type CompatDatabaseClass = new (file: string, options?: { readonly?: boolean; timeout?: number }) => CompatDatabase;

/**
 * The slice of the better-sqlite3 API that TypeORM's better-sqlite3 driver calls
 * (prepare/pragma/exec/close, and statement.reader/all/run), on top of node:sqlite.
 */
export function createCompatDatabaseClass(Sqlite: typeof DatabaseSync): CompatDatabaseClass {
    return class implements CompatDatabase {
        private readonly db: DatabaseSync;

        constructor(file: string, options: { readonly?: boolean; timeout?: number } = {}) {
            this.db = new Sqlite(file, {
                readOnly: options.readonly === true,
                ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
            });
        }

        prepare(sql: string): CompatStatement {
            const statement = this.db.prepare(sql);
            return {
                reader: statement.columns().length > 0,
                all: (...params) => statement.all(...params).map((row) => ({ ...row })),
                run: (...params) => {
                    const result = statement.run(...params);
                    return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid };
                },
            };
        }

        pragma(source: string): Row[] {
            return this.prepare(`PRAGMA ${source}`).all();
        }

        exec(sql: string): void {
            this.db.exec(sql);
        }

        close(): void {
            this.db.close();
        }
    };
}

/**
 * The Veramo DID store is the only user of better-sqlite3, a V8-ABI addon that fails to
 * load when node_modules was built for another Node major than the one running the
 * benchmark. When that happens, serve require('better-sqlite3') from the adapter so the
 * real Veramo code path still runs. Returns a note for the results, or null when the
 * native module works.
 */
export async function ensureSqliteDriver(): Promise<string | null> {
    const serverRequire = createRequire(path.join(SERVER_DIR, 'package.json'));
    let resolved: string;
    try {
        resolved = serverRequire.resolve('better-sqlite3');
    } catch {
        return null;
    }
    try {
        const Native = serverRequire(resolved) as new (file: string) => { close(): void };
        new Native(':memory:').close();
        return null;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ERR_DLOPEN_FAILED') throw error;
    }

    const { DatabaseSync: Sqlite } = await import('node:sqlite');
    const adapter = new Module(resolved);
    adapter.filename = resolved;
    adapter.exports = createCompatDatabaseClass(Sqlite);
    adapter.loaded = true;
    serverRequire.cache[resolved] = adapter;
    return `better-sqlite3 in node_modules does not load on Node ${process.version}; the Veramo DID store ran on node:sqlite through an adapter`;
}
