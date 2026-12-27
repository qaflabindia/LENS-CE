declare module 'node:sqlite' {
    interface StatementSync {
        columns(): Array<{ name: string }>;
        all(...params: unknown[]): Array<Record<string, unknown>>;
        run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
    }
    class DatabaseSync {
        constructor(file: string, options?: { readOnly?: boolean; timeout?: number });
        prepare(sql: string): StatementSync;
        exec(sql: string): void;
        close(): void;
    }
}
