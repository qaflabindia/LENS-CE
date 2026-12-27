import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// QAF Lab India's commercial licence module is git-ignored, so a public clone
// does not have it. These paths stay dynamic so the public code compiles alone.
const PRIVATE_SERVICE = '../services/license.service';
const PRIVATE_ROUTES = '../routes/license.routes';

const locate = (path: string): string | null => {
    for (const extension of ['.js', '.ts']) {
        const url = new URL(`${path}${extension}`, import.meta.url);
        if (existsSync(fileURLToPath(url))) return url.href;
    }
    return null;
};

export const hasPrivateLicensing = locate(PRIVATE_SERVICE) !== null;

const load = async (path: string): Promise<Record<string, unknown>> => {
    const href = locate(path);
    if (!href) throw new Error(`The private licence module is incomplete: ${path} is missing.`);
    return import(/* @vite-ignore */ href);
};

export const loadPrivateService = () => load(PRIVATE_SERVICE);
export const loadPrivateRoutes = () => load(PRIVATE_ROUTES);
