import { request } from 'http';
import type { Profile, CheckResult } from '../types.js';

function httpGet(url: string, timeoutMs = 5000): Promise<{ status: number; body: string; ms: number }> {
    return new Promise((resolve, reject) => {
        const start = Date.now();
        const req = request(url, (res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body, ms: Date.now() - start }));
        });
        req.setTimeout(timeoutMs, () => { req.destroy(); reject(new Error('timeout')); });
        req.on('error', reject);
        req.end();
    });
}

export async function checkApi(profile: Profile): Promise<CheckResult> {
    // For prod, check via docker-side localhost; for dev same.
    const url = `${profile.apiUrl}/health`;
    try {
        let status: number, body: string, ms: number;
        if (profile.env === 'prod') {
            // Run the check inside the VM via docker exec on lens_api
            const raw = await profile.dockerExec(
                'lens_api',
                `node -e "require('http').get('http://127.0.0.1:3000/health',r=>{let b='';r.on('data',c=>b+=c);r.on('end',()=>{process.stdout.write(JSON.stringify({s:r.statusCode,b}))})}).on('error',e=>process.stdout.write(JSON.stringify({s:0,b:e.message})))"`,
            );
            const parsed = JSON.parse(raw);
            status = parsed.s;
            body   = parsed.b;
            ms     = 0;
        } else {
            ({ status, body, ms } = await httpGet(url));
        }

        if (status === 200) {
            let detail = `${ms > 0 ? ms + 'ms' : 'via docker'}`;
            try {
                const parsed = JSON.parse(body);
                if (parsed.version) detail += ` · v${parsed.version}`;
            } catch { /* body not JSON */ }
            return { service: 'API', severity: 'ok', summary: `healthy · ${detail}` };
        }

        return {
            service: 'API',
            severity: 'critical',
            summary: `unhealthy — HTTP ${status}`,
            details: [body.slice(0, 200)],
        };
    } catch (err: any) {
        return {
            service: 'API',
            severity: 'critical',
            summary: `unreachable — ${err.message}`,
            suggestion: 'Run: docker compose up -d api',
        };
    }
}
