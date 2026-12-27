import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok } from '../helpers.js';

const execFileAsync = promisify(execFile);

type DiscoveredContainer = {
    containerId: string;
    image: string;
    status: string;
    ports: string;
    name: string;
    candidateUrls: string[];
    mcpCandidateUrls: string[];
};

async function run(command: string, args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
    try {
        const result = await execFileAsync(command, args, { timeout: 8000, maxBuffer: 1024 * 1024 });
        return { ok: true, stdout: result.stdout, stderr: result.stderr };
    } catch (err: unknown) {
        const e = err as { stdout?: string; stderr?: string; message?: string };
        return { ok: false, stdout: e.stdout ?? '', stderr: e.stderr ?? e.message ?? '' };
    }
}

function parseDockerPs(text: string) {
    const lines = text.split('\n').filter((line) => line.trim());
    const rows = lines.map((line) => {
        try {
            const row = JSON.parse(line) as {
                ID?: string;
                Image?: string;
                Status?: string;
                Ports?: string;
                Names?: string;
            };
            const ports = row.Ports ?? '';
            const candidateUrls = candidateUrlsForPorts(ports);
            return {
                containerId: row.ID ?? '',
                image: row.Image ?? '',
                status: row.Status ?? '',
                ports,
                name: row.Names ?? '',
                candidateUrls,
                mcpCandidateUrls: candidateUrls.map((url) => `${url}/mcp`),
            };
        } catch {
            return null;
        }
    }).filter((row): row is DiscoveredContainer => row !== null && Boolean(row.containerId));

    if (rows.length > 0) return rows;

    return lines.slice(1).map((line) => {
        const parts = line.split(/\s{2,}/);
        const ports = parts[5] ?? '';
        const candidateUrls = candidateUrlsForPorts(ports);
        return {
            containerId: parts[0] ?? '',
            image: parts[1] ?? '',
            status: parts[4] ?? '',
            ports,
            name: parts[6] ?? '',
            candidateUrls,
            mcpCandidateUrls: candidateUrls.map((url) => `${url}/mcp`),
        };
    }).filter((row) => row.containerId);
}

function candidateUrlsForPorts(ports: string): string[] {
    const matches = [...ports.matchAll(/(?:0\.0\.0\.0|\[::\]|127\.0\.0\.1):(\d+)->/g)];
    const uniquePorts = [...new Set(matches.map((match) => match[1]))];
    return uniquePorts.flatMap((port) => [
        `http://host.docker.internal:${port}`,
        `http://127.0.0.1:${port}`,
        `http://localhost:${port}`,
    ]);
}

function parseListeners(text: string) {
    const lines = text.split('\n').filter((line) => line.trim());
    return lines.slice(1).map((line) => {
        const parts = line.trim().split(/\s+/);
        const name = parts[0] ?? '';
        const pid = parts[1] ?? '';
        const endpoint = parts[parts.length - 1] ?? '';
        return { process: name, pid, endpoint };
    }).filter((row) => row.endpoint.includes(':'));
}

registerCapability(
    {
        name: CAPABILITY_NAMES.DISCOVER_LOCAL_SERVICES,
        description: 'Discover local Docker containers and listening TCP ports visible to the LENS host. Use this before registering MCP servers or local APIs so the agent can find ports such as Superset MCP without relying on hardcoded URLs.',
        inputSchema: {
            type: 'object',
            properties: {
                includeDocker: {
                    type: 'boolean',
                    description: 'Include docker ps -a results when docker is available. Defaults to true.',
                    default: true,
                },
                includePorts: {
                    type: 'boolean',
                    description: 'Include listening TCP ports when lsof is available. Defaults to true.',
                    default: true,
                },
                search: {
                    type: 'string',
                    description: 'Optional case-insensitive filter applied to container names/images and listener endpoints.',
                },
            },
            required: [],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'discovery',
        maxOutputChars: 20000,
    },
    async (call) => {
        const { includeDocker = true, includePorts = true, search } = call.input as {
            includeDocker?: boolean;
            includePorts?: boolean;
            search?: string;
        };
        const needle = search?.toLowerCase();

        const [docker, ports] = await Promise.all([
            includeDocker ? run('docker', ['ps', '-a', '--format', '{{json .}}']) : Promise.resolve({ ok: false, stdout: '', stderr: '' }),
            includePorts ? run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN']) : Promise.resolve({ ok: false, stdout: '', stderr: '' }),
        ]);

        let containers = docker.ok ? parseDockerPs(docker.stdout) : [];
        let listeners = ports.ok ? parseListeners(ports.stdout) : [];

        if (needle) {
            containers = containers.filter((row) =>
                `${row.image} ${row.ports} ${row.name} ${row.status}`.toLowerCase().includes(needle),
            );
            listeners = listeners.filter((row) =>
                `${row.process} ${row.endpoint}`.toLowerCase().includes(needle),
            );
        }

        return ok({
            dockerAvailable: docker.ok,
            portScanAvailable: ports.ok,
            dockerError: docker.ok ? null : docker.stderr.slice(0, 1000),
            portScanError: ports.ok ? null : ports.stderr.slice(0, 1000),
            containers,
            listeners,
            hints: [
                'For MCP over HTTP, probe likely endpoints with add_mcp_server using transport="http" and a discovered mcpCandidateUrl.',
                'When LENS runs in Docker, prefer host.docker.internal candidate URLs for host-published ports.',
            ],
        });
    },
);
