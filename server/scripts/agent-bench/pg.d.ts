declare module 'pg' {
    interface QueryResult {
        rowCount: number | null;
        rows: unknown[];
    }
    class Client {
        constructor(config: { connectionString: string });
        connect(): Promise<void>;
        query(text: string, values?: unknown[]): Promise<QueryResult>;
        end(): Promise<void>;
    }
    const pg: { Client: typeof Client };
    export default pg;
}
