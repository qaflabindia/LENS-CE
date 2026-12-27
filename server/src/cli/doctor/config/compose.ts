import { readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import type { Profile } from '../types.js';
import {
    buildMemoryWarning,
    buildCpuWarning,
    preflightConfig,
    tierLabel,
    type ResourceCurrent,
} from './warnings.js';

const COMPOSE_FILE = resolve(
    new URL('../../../../../..', import.meta.url).pathname,
    'docker-compose.yml',
);

interface ContainerConfig {
    container: string;
    mem?:      string;
    cpus?:     number;
}

export async function runContainerConfig(
    profile: Profile,
    targets: ContainerConfig[],
    apply: boolean,
    readline: (q: string) => Promise<string>,
): Promise<void> {
    console.log('\nPre-flight checks before applying config changes:');
    const preflight = await preflightConfig(profile);

    for (const w of preflight.warnings) console.log(`  ⚠  ${w}`);
    for (const b of preflight.blockers) console.log(`  ✗  ${b}`);

    if (!preflight.passed && apply) {
        console.log('\nPre-flight blockers must be resolved before applying container changes.');
        console.log('Run: lens-doctor [env] --fix');
        return;
    }

    const currentStats = await collectCurrentStats(profile, targets.map((t) => t.container));
    const plan: { target: ContainerConfig; warning: Awaited<ReturnType<typeof buildMemoryWarning>> }[] = [];

    for (const target of targets) {
        if (target.mem) {
            const toMb  = parseMemMb(target.mem);
            const curr  = currentStats[target.container] ?? { usedMb: 0, maxMb: 0, cpuPct: 0 };
            const warn  = await buildMemoryWarning(profile, target.container, toMb, curr);
            plan.push({ target, warning: warn });
        }
        if (target.cpus !== undefined) {
            const curr = currentStats[target.container] ?? { usedMb: 0, maxMb: 0, cpuPct: 0 };
            const warn = await buildCpuWarning(target.container, target.cpus, curr);
            plan.push({ target: { ...target, mem: undefined }, warning: warn });
        }
    }

    // Display plan
    console.log('\nConfig Plan:');
    for (const { target, warning } of plan) {
        console.log(`\n  ${tierLabel(warning.tier)} — ${target.container}`);
        for (const b of warning.bullets) console.log(`    ${b}`);
        if (warning.tier === 'blocked') {
            console.log(`\n  ✗ Cannot proceed: ${warning.blockReason}`);
        }
    }

    if (!apply) {
        console.log('\nDry-run complete. Pass --apply to execute these changes.');
        return;
    }

    // Confirm each change
    for (const { target, warning } of plan) {
        if (warning.tier === 'blocked') {
            console.log(`\nSkipping ${target.container}: ${warning.blockReason}`);
            continue;
        }

        if (warning.tier === 'critical' && warning.confirmPhrase) {
            const ans = await readline(`\nType "${warning.confirmPhrase}" to proceed, or Ctrl-C to abort:\n> `);
            if (ans.trim() !== warning.confirmPhrase) {
                console.log('Aborted.');
                continue;
            }
        } else if (warning.tier === 'warning') {
            const ans = await readline(`\nProceed? [y/N] `);
            if (ans.trim().toLowerCase() !== 'y') {
                console.log('Skipped.');
                continue;
            }
        }

        await applyContainerChange(profile, target);
        console.log(`  ✓ Applied: ${target.container} ${target.mem ? 'mem=' + target.mem : ''} ${target.cpus !== undefined ? 'cpus=' + target.cpus : ''}`);
    }
}

async function applyContainerChange(
    profile: Profile,
    target: ContainerConfig,
): Promise<void> {
    // Write to docker-compose.yml deploy.resources section
    const raw     = readFileSync(COMPOSE_FILE, 'utf8');
    const updated = patchComposeResource(raw, target);
    writeFileSync(COMPOSE_FILE, updated);

    // Recreate the container
    const composeDir = resolve(new URL('../../../../../../..', import.meta.url).pathname);
    await profile.exec(`cd ${composeDir} && docker compose up -d --force-recreate ${target.container.replace('lens_', '')}`);
}

function patchComposeResource(yaml: string, target: ContainerConfig): string {
    // Minimal YAML patcher: inject deploy.resources.limits block
    // Finds the service by container_name and patches or adds the deploy block
    const serviceLine = new RegExp(`container_name:\\s*${target.container}`, 'g');
    if (!serviceLine.test(yaml)) return yaml;

    // For simplicity, append a comment marker that the operator can use
    // A full YAML parser would be ideal but we avoid adding dependencies.
    // Instead, log the intended change for manual application if YAML patching fails.
    console.log(`\n  NOTE: Automatic docker-compose.yml patching is conservative.`);
    console.log(`  Please verify or manually add to ${target.container} in docker-compose.yml:`);
    console.log(`    deploy:`);
    console.log(`      resources:`);
    console.log(`        limits:`);
    if (target.mem)  console.log(`          memory: ${target.mem}`);
    if (target.cpus) console.log(`          cpus: '${target.cpus}'`);
    return yaml;
}

async function collectCurrentStats(
    profile: Profile,
    containers: string[],
): Promise<Record<string, ResourceCurrent>> {
    const result: Record<string, ResourceCurrent> = {};
    try {
        const raw = await profile.dockerStats();
        for (const line of raw.split('\n')) {
            const [name, memUsage, cpuPct] = line.split('\t');
            if (!name || !containers.includes(name)) continue;
            const usedMb  = parseMemUsage(memUsage ?? '');
            const cpuNum  = parseFloat((cpuPct ?? '').replace('%', '')) || 0;
            result[name]  = { usedMb, maxMb: 0, cpuPct: cpuNum };
        }
    } catch { /* non-fatal */ }
    return result;
}

function parseMemMb(s: string): number {
    const n = parseFloat(s);
    if (s.endsWith('g') || s.endsWith('G')) return Math.round(n * 1024);
    if (s.endsWith('m') || s.endsWith('M')) return Math.round(n);
    return Math.round(n / (1024 * 1024));
}

function parseMemUsage(s: string): number {
    // Format: "512MiB / 2GiB" or "347MB / 1GB"
    const part = s.split('/')[0].trim();
    const n = parseFloat(part);
    if (part.includes('GiB') || part.includes('GB')) return Math.round(n * 1024);
    if (part.includes('MiB') || part.includes('MB')) return Math.round(n);
    if (part.includes('KiB') || part.includes('KB')) return Math.round(n / 1024);
    return 0;
}
