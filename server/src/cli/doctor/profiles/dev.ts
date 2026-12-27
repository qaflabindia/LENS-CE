import { exec } from 'child_process';
import { promisify } from 'util';
import type { Profile } from '../types.js';

const execAsync = promisify(exec);

const run = (cmd: string) =>
    execAsync(cmd, { encoding: 'utf8' }).catch((e) => ({
        stdout: e.stdout ?? '',
        stderr: e.stderr ?? String(e.message),
    }));

export function devProfile(): Profile {
    return {
        env: 'dev',
        apiUrl: 'http://localhost:3000',

        exec: run,

        dockerLogs: async (container, since) => {
            const { stdout, stderr } = await run(
                `docker logs --since ${since} ${container} 2>&1`,
            );
            return stdout || stderr;
        },

        dockerExec: async (container, cmd) => {
            const { stdout } = await run(`docker exec ${container} ${cmd}`);
            return stdout.trim();
        },

        dockerStats: async () => {
            const { stdout } = await run(
                `docker stats --no-stream --format "{{.Name}}\\t{{.MemUsage}}\\t{{.CPUPerc}}\\t{{.MemPerc}}"`,
            );
            return stdout.trim();
        },

        dfH: async () => {
            const { stdout } = await run(`df -h /`);
            return stdout.trim();
        },
    };
}
