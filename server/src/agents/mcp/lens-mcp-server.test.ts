import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import path from 'node:path';

describe('LENS MCP Server — Holiday Governance Tools', () => {
    const scriptPath = path.resolve(__dirname, '../../../scripts/lens-mcp-server.cjs');

    const invokeMcp = (messages: any[]): Promise<any[]> => {
        return new Promise((resolve, reject) => {
            const proc = spawn('node', [scriptPath], {
                env: {
                    ...process.env,
                    LENS_BASE_URL: 'http://localhost:3000',
                },
            });

            let out = '';
            let err = '';

            proc.stdout.on('data', (d) => {
                out += d.toString();
            });
            proc.stderr.on('data', (d) => {
                err += d.toString();
            });

            for (const msg of messages) {
                proc.stdin.write(JSON.stringify(msg) + '\n');
            }
            proc.stdin.end();

            proc.on('close', (code) => {
                if (code !== 0 && err) {
                    return reject(new Error(`MCP server exited with code ${code}: ${err}`));
                }
                const responses = out
                    .trim()
                    .split('\n')
                    .filter(Boolean)
                    .map((l) => JSON.parse(l));
                resolve(responses);
            });
        });
    };

    it('initializes protocol and exposes server metadata', async () => {
        const responses = await invokeMcp([{ jsonrpc: '2.0', id: 1, method: 'initialize' }]);
        expect(responses).toHaveLength(1);
        expect(responses[0].result.serverInfo.name).toBe('lens');
        expect(responses[0].result.capabilities.tools).toBeDefined();
    });

    it('lists all 9 flat and 9 domain holiday governance tools in tools/list', async () => {
        const responses = await invokeMcp([{ jsonrpc: '2.0', id: 2, method: 'tools/list' }]);
        expect(responses).toHaveLength(1);
        const tools = responses[0].result.tools;

        const expectedFlatTools = [
            'lens_list_holiday_sets',
            'lens_get_holiday_set',
            'lens_create_holiday_set',
            'lens_update_holiday_set',
            'lens_delete_holiday_set',
            'lens_add_holidays',
            'lens_update_holiday',
            'lens_delete_holiday',
            'lens_assign_holiday_set',
        ];

        const expectedDomainTools = [
            'lens.holiday_set.list',
            'lens.holiday_set.get',
            'lens.holiday_set.create',
            'lens.holiday_set.update',
            'lens.holiday_set.delete',
            'lens.holiday.add',
            'lens.holiday.update',
            'lens.holiday.delete',
            'lens.holiday_set.assign_user',
        ];

        const toolNames = new Set(tools.map((t: any) => t.name));
        for (const name of expectedFlatTools) {
            expect(toolNames.has(name)).toBe(true);
        }
        for (const name of expectedDomainTools) {
            expect(toolNames.has(name)).toBe(true);
        }
    });

    it('reports holiday_set as available in lens.capability.discover', async () => {
        const responses = await invokeMcp([
            { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'lens.capability.discover', arguments: {} } },
        ]);
        expect(responses).toHaveLength(1);
        const parsed = JSON.parse(responses[0].result.content[0].text);
        expect(parsed.data.available).toContain('holiday_set');
    });

    it('exposes holiday_calendars registry in lens.registry.list', async () => {
        const responses = await invokeMcp([
            { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'lens.registry.list', arguments: {} } },
        ]);
        expect(responses).toHaveLength(1);
        const parsed = JSON.parse(responses[0].result.content[0].text);
        const holidayRegistry = parsed.data.registries.find((r: any) => r.name === 'holiday_calendars');
        expect(holidayRegistry).toBeDefined();
        expect(holidayRegistry.tools).toContain('lens.holiday_set.list');
        expect(holidayRegistry.tools).toContain('lens.holiday_set.create');
        expect(holidayRegistry.tools).toContain('lens.holiday_set.assign_user');
    });
});
