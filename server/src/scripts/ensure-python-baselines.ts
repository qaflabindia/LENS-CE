import { access, readdir } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import path from 'node:path';
import {
    ensureTenantPythonBaseline,
    tenantVenvPython,
} from '../agents/capabilities/handlers/python-environment.js';

const sharedRoot = process.env.LENS_SHARED_PATH?.trim() || '/app/shared';
const entries = await readdir(sharedRoot, { withFileTypes: true });
let repaired = 0;

for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const tenantRoot = path.join(sharedRoot, entry.name);
    try {
        await access(tenantVenvPython(tenantRoot), fsConstants.X_OK);
    } catch {
        continue;
    }
    const baseline = await ensureTenantPythonBaseline(tenantRoot);
    repaired += 1;
    console.log(`[startup] Python baseline ready for tenant ${entry.name.slice(0, 8)} (${Object.keys(baseline.packages).length} packages)`);
}

console.log(`[startup] Verified ${repaired} existing tenant Python environment(s)`);
