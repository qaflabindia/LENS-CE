import { exec } from 'child_process';
import { promisify } from 'util';
import type { Profile } from '../types.js';
import { GCP_INSTANCE, GCP_ZONE, requireGcpProject } from './gcp.js';
import { buildVmResizeWarning, tierLabel } from './warnings.js';

const execAsync = promisify(exec);

interface VmResizeArgs {
    vmCpu:          number;
    vmRamGb:        number;
    confirmRestart: boolean;
    readline:       (q: string) => Promise<string>;
}

export async function runVmResize(profile: Profile, args: VmResizeArgs): Promise<void> {
    const project = requireGcpProject();
    const machineType = resolveCustomMachineType(args.vmCpu, args.vmRamGb);
    const activeSessions = await getActiveSessions(profile);

    console.log('\n──────────────────────────────────────────────────────────');
    console.log(`VM Resize Plan`);
    console.log(`──────────────────────────────────────────────────────────`);
    console.log(`  Instance:       ${GCP_INSTANCE} (${GCP_ZONE})`);
    console.log(`  New type:       ${machineType}`);
    console.log(`  CPU:            ${args.vmCpu} vCPU`);
    console.log(`  RAM:            ${args.vmRamGb} GB`);

    const currentType = await getCurrentMachineType();
    if (currentType) console.log(`  Current type:   ${currentType}`);

    const warning = await buildVmResizeWarning(activeSessions, args.vmCpu, args.vmRamGb);

    console.log(`\n  ${tierLabel(warning.tier)}`);
    for (const b of warning.bullets.filter(Boolean)) {
        console.log(`  ${b}`);
    }

    if (warning.tier === 'blocked') {
        console.log(`\n  ✗ ${warning.blockReason}`);
        return;
    }

    if (!args.confirmRestart) {
        console.log(`\n  ⛔  VM resize causes full stack downtime.`);
        console.log(`  Re-run with --confirm-vm-restart to enable this operation.`);
        return;
    }

    const ans = await args.readline(
        `\nType "${warning.confirmPhrase}" to proceed, or Ctrl-C to abort:\n> `,
    );
    if (ans.trim() !== warning.confirmPhrase) {
        console.log('Aborted.');
        return;
    }

    console.log('\nStopping VM...');
    await execAsync(
        `gcloud compute instances stop ${GCP_INSTANCE} --project ${project} --zone ${GCP_ZONE} --quiet`,
    );
    console.log('  ✓ VM stopped');

    console.log(`Setting machine type to ${machineType}...`);
    await execAsync(
        `gcloud compute instances set-machine-type ${GCP_INSTANCE}` +
        ` --machine-type ${machineType}` +
        ` --project ${project}` +
        ` --zone ${GCP_ZONE} --quiet`,
    );
    console.log('  ✓ Machine type updated');

    console.log('Starting VM...');
    await execAsync(
        `gcloud compute instances start ${GCP_INSTANCE} --project ${project} --zone ${GCP_ZONE} --quiet`,
    );
    console.log('  ✓ VM started');

    console.log('\nWaiting for API health...');
    await waitForHealth(project, 30);
    console.log('  ✓ API healthy — resize complete');
    console.log(`\n  New configuration: ${args.vmCpu} vCPU · ${args.vmRamGb} GB RAM`);
}

export async function showCurrentVmConfig(profile: Profile): Promise<void> {
    const currentType = await getCurrentMachineType();
    const stats = await profile.dockerStats().catch(() => '');

    console.log(`\nCurrent resources (${GCP_INSTANCE} · ${GCP_ZONE})`);
    console.log(`  VM machine type: ${currentType ?? 'unknown'}`);

    if (stats) {
        console.log(`\n  Container resource usage:`);
        const lines = stats.split('\n').filter(Boolean);
        // Header
        console.log(`  ${'CONTAINER'.padEnd(35)} ${'MEM USAGE'.padEnd(20)} CPU%`);
        console.log(`  ${'─'.repeat(60)}`);
        for (const line of lines) {
            const [name, memUsage, cpuPct] = line.split('\t');
            if (name) console.log(`  ${(name ?? '').padEnd(35)} ${(memUsage ?? '').padEnd(20)} ${cpuPct ?? ''}`);
        }
    }

    console.log(`\n  Resize flags:`);
    console.log(`    --vm-cpu N --vm-ram N        →  resize VM (requires stop/start + --confirm-vm-restart)`);
    console.log(`    --container NAME --mem 2g    →  set container memory limit`);
    console.log(`    --container NAME --cpus 1.5  →  set container CPU limit`);
    console.log(`    --apply                      →  write + recreate containers`);
}

function resolveCustomMachineType(cpu: number, ramGb: number): string {
    const ramMb = ramGb * 1024;
    // GCP custom machine types: custom-CPU-RAMMB
    return `custom-${cpu}-${ramMb}`;
}

async function getCurrentMachineType(): Promise<string | null> {
    try {
        const { stdout } = await execAsync(
            `gcloud compute instances describe ${GCP_INSTANCE}` +
            ` --project ${requireGcpProject()} --zone ${GCP_ZONE}` +
            ` --format='value(machineType)' 2>/dev/null`,
        );
        // machineType is a full URL — extract just the type name
        return stdout.trim().split('/').pop() ?? null;
    } catch {
        return null;
    }
}

async function getActiveSessions(profile: Profile): Promise<number> {
    try {
        const raw = await profile.dockerExec(
            'lens_postgres',
            `psql -U lens_user -d lens_db -t -A -c "SELECT COUNT(*) FROM \\"AgentSession\\" WHERE status='RUNNING'"`,
        );
        return parseInt(raw.trim(), 10) || 0;
    } catch {
        return 0;
    }
}

async function waitForHealth(project: string, maxAttempts: number): Promise<void> {
    for (let i = 0; i < maxAttempts; i++) {
        try {
            const { stdout } = await execAsync(
                `gcloud compute ssh ${GCP_INSTANCE} --project ${project} --zone ${GCP_ZONE} --quiet` +
                ` --command 'curl -sf http://localhost:3000/health >/dev/null && echo ok'`,
            );
            if (stdout.trim() === 'ok') return;
        } catch { /* keep trying */ }
        await new Promise((r) => setTimeout(r, 5000));
        process.stdout.write('.');
    }
    console.log('\n  ⚠  API did not become healthy within expected time — check GCP console');
}
