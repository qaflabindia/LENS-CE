import { exec } from 'child_process';
import { promisify } from 'util';
import type { Profile } from '../types.js';
import { GCP_INSTANCE, GCP_ZONE, requireGcpProject } from '../config/gcp.js';

const execAsync = promisify(exec);

// Wraps a shell command to run on the remote GCP instance via gcloud ssh.
// Single-quotes the command body; internal single-quotes are escaped.
function buildRemoteCommand(project: string, cmd: string): string {
    const escaped = cmd.replace(/'/g, `'\\''`);
    return (
        `gcloud compute ssh ${GCP_INSTANCE}` +
        ` --project ${project}` +
        ` --zone ${GCP_ZONE}` +
        ` --quiet` +
        ` --command '${escaped}'`
    );
}

const run = async (cmd: string) => {
    try {
        return await execAsync(cmd, { encoding: 'utf8' });
    } catch (e: any) {
        return { stdout: e.stdout ?? '', stderr: e.stderr ?? String(e.message) };
    }
};

export function prodProfile(): Profile {
    const project = requireGcpProject();
    const remote = (cmd: string) => buildRemoteCommand(project, cmd);

    return {
        env: 'prod',
        apiUrl: 'http://localhost:3000',  // accessed via SSH tunnel / docker-side
        gcp: { project, zone: GCP_ZONE, instance: GCP_INSTANCE },

        exec: (cmd) => run(remote(cmd)),

        dockerLogs: async (container, since) => {
            const { stdout, stderr } = await run(
                remote(`docker logs --since ${since} ${container} 2>&1`),
            );
            return stdout || stderr;
        },

        dockerExec: async (container, cmd) => {
            const { stdout } = await run(remote(`docker exec ${container} ${cmd}`));
            return stdout.trim();
        },

        dockerStats: async () => {
            const { stdout } = await run(
                remote(
                    `docker stats --no-stream --format "{{.Name}}\\t{{.MemUsage}}\\t{{.CPUPerc}}\\t{{.MemPerc}}"`,
                ),
            );
            return stdout.trim();
        },

        dfH: async () => {
            const { stdout } = await run(remote(`df -h /`));
            return stdout.trim();
        },
    };
}
