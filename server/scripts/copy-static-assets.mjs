// tsc emits only .ts → .js; runtime-loaded assets (SKILL.md trees, prompt
// markdown, GRC framework packs) resolve relative to import.meta.url and must
// exist under dist/ for `npm start`.
import { cp, stat } from 'node:fs/promises';

const assetDirs = ['src/skills', 'src/prompts', 'src/policies', 'src/risk/packs'];

for (const dir of assetDirs) {
    const exists = await stat(dir).then(() => true).catch(() => false);
    if (!exists) continue;
    const target = dir.replace(/^src\//, 'dist/');
    await cp(dir, target, {
        recursive: true,
        filter: (source) => !/\.(ts|tsx)$/.test(source),
    });
    console.log(`[assets] ${dir} → ${target}`);
}
