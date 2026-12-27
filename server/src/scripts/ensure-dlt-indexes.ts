import http from 'node:http';

interface CouchResponse {
    statusCode: number;
    body: string;
}

const indexPayload = JSON.stringify({
    index: { fields: ['docType', 'taskId', 'timestamp'] },
    name: 'idx_task_history',
    type: 'json'
});

function shouldSkipLedgerIndexes() {
    if (process.env.ENABLE_LEDGER_MOCK === 'true') {
        return true;
    }

    if (process.env.ENABLE_LEDGER_MOCK === 'false') {
        return false;
    }

    return !process.env.FABRIC_CONNECTION_PROFILE;
}

function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function couchRequest(host: string, method: string, path: string, body?: string): Promise<CouchResponse> {
    return new Promise((resolve, reject) => {
        const username = process.env.FABRIC_COUCHDB_USER || 'admin';
        const password = process.env.FABRIC_COUCHDB_PASSWORD || 'adminpw';
        const headers: Record<string, string | number> = {
            Authorization: 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64')
        };

        if (body) {
            headers['Content-Type'] = 'application/json';
            headers['Content-Length'] = Buffer.byteLength(body);
        }

        const req = http.request({ host, port: 5984, method, path, headers }, (res) => {
            let responseBody = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => {
                responseBody += chunk;
            });
            res.on('end', () => {
                resolve({ statusCode: res.statusCode || 0, body: responseBody });
            });
        });

        req.on('error', reject);
        req.setTimeout(5000, () => {
            req.destroy(new Error(`Timed out calling ${method} ${host}${path}`));
        });

        if (body) {
            req.write(body);
        }

        req.end();
    });
}

async function isCouchReachable(host: string): Promise<boolean> {
    try {
        const res = await couchRequest(host, 'GET', '/');
        return res.statusCode === 200;
    } catch {
        return false;
    }
}

async function waitForDatabase(host: string, databaseName: string): Promise<boolean> {
    const waitMs = Number(process.env.FABRIC_COUCHDB_WAIT_MS || 30000);
    const deadline = Date.now() + waitMs;

    while (Date.now() < deadline) {
        try {
            const res = await couchRequest(host, 'GET', `/${databaseName}`);
            if (res.statusCode === 200) {
                return true;
            }
        } catch {
            // Fabric creates the CouchDB database after the peer opens the ledger.
        }

        await sleep(2000);
    }

    return false;
}

async function ensureIndex(host: string, databaseName: string): Promise<boolean> {
    if (!(await isCouchReachable(host))) {
        console.warn(`[DLT] CouchDB host ${host} is not reachable — skipping index bootstrap.`);
        return false;
    }

    const ready = await waitForDatabase(host, databaseName);
    if (!ready) {
        console.warn(
            `[DLT] Database ${databaseName} not yet created on ${host} — chaincode may not have been invoked yet. ` +
            `Indexes will be missing until the chaincode creates the database.`
        );
        return false;
    }

    const res = await couchRequest(host, 'POST', `/${databaseName}/_index`, indexPayload);
    if (res.statusCode >= 400) {
        console.warn(`[DLT] Could not create history index on ${host}: ${res.body}`);
        return false;
    }

    console.log(`[DLT] CouchDB history index ready on ${host}.`);
    return true;
}

async function main() {
    if (shouldSkipLedgerIndexes()) {
        console.log('[DLT] Ledger mock mode — skipping CouchDB index bootstrap.');
        return;
    }

    const hosts = (process.env.FABRIC_COUCHDB_HOSTS || 'couchdb0,couchdb1')
        .split(',')
        .map((host) => host.trim())
        .filter(Boolean);

    if (hosts.length === 0) {
        console.warn('[DLT] FABRIC_COUCHDB_HOSTS is empty — skipping CouchDB index bootstrap.');
        return;
    }

    const databaseName =
        process.env.FABRIC_COUCHDB_DATABASE ||
        `${process.env.FABRIC_CHANNEL || 'mychannel'}_${process.env.FABRIC_CHAINCODE || 'agentic-ledger'}`;

    const results = await Promise.all(hosts.map((host) => ensureIndex(host, databaseName)));
    const allReady = results.every(Boolean);

    if (!allReady) {
        console.warn('[DLT] One or more CouchDB hosts are not fully indexed. Server will start without DLT query indexes.');
    }
}

main().catch((error) => {
    console.error('[DLT] Unexpected error during CouchDB index bootstrap (non-fatal):', error);
    // Always exit 0 — DLT indexing must never block core server startup.
});
