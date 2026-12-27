import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const handlersDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'handlers');
const discoveredFiles = new Set<string>();
let discoveryPromise: Promise<void> | null = null;

function isCandidate(filename: string): boolean {
    if (filename === 'index.ts' || filename === 'index.js') return false;
    if (filename.endsWith('.d.ts') || filename.endsWith('.map')) return false;
    if (filename.endsWith('.test.ts') || filename.endsWith('.test.js')) return false;
    return filename.endsWith('.ts') || filename.endsWith('.js');
}

export async function discoverCapabilityHandlers(refresh = false): Promise<void> {
    if (!refresh && discoveryPromise) {
        await discoveryPromise;
        return;
    }

    discoveryPromise = (async () => {
        const entries = await readdir(handlersDir);
        const candidates = entries.filter(isCandidate).sort();

        for (const filename of candidates) {
            const fullPath = path.join(handlersDir, filename);
            if (!refresh && discoveredFiles.has(fullPath)) continue;

            const source = await readFile(fullPath, 'utf8');
            if (!source.includes('registerCapability(')) continue;

            await import(pathToFileURL(fullPath).href);
            discoveredFiles.add(fullPath);
        }
    })();

    await discoveryPromise;
}
