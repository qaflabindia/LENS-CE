import prisma from '../lib/prisma.js';
import { toolsetAvailability } from '../agents/capabilities/toolset-availability.service.js';

export class ToolsetService {
    /**
     * List every toolset descriptor merged with its live DB state.
     * Returns all known toolsets — enabled and disabled.
     */
    static async listAll() {
        const dbRows = await prisma.systemToolsetConfig.findMany();
        const dbMap = new Map(dbRows.map((row) => [row.name, row]));

        const descriptors = toolsetAvailability.listAll() as Array<{
            name: string;
            label: string;
            description: string;
            selfServiceable: boolean;
            configKey: string;
            setupInstructions: string;
            available?: boolean;
        }>;

        return descriptors.map((d) => {
            const row = dbMap.get(d.name) ?? null;
            const enabled = row ? row.enabled : toolsetAvailability.isEnabled(d.name);
            return {
                name: d.name,
                label: d.label,
                description: d.description,
                selfServiceable: d.selfServiceable,
                setupInstructions: d.setupInstructions,
                enabled,
                managedInDb: Boolean(row),
                addedByUserId: row?.addedByUserId ?? null,
                addedByRole: row?.addedByRole ?? null,
                addedAt: row?.addedAt ?? null,
                removedByUserId: row?.removedByUserId ?? null,
                removedAt: row?.removedAt ?? null,
                notes: row?.notes ?? null,
            };
        });
    }

    /**
     * Enable a toolset. Allowed by ADMIN and SOVEREIGN_ADMIN.
     */
    static async enable(name: string, actor: { userId: string; role: string }) {
        const descriptor = toolsetAvailability.getDescriptor(name);
        if (!descriptor) {
            throw new Error(`Unknown toolset: ${name}`);
        }

        const existing = await prisma.systemToolsetConfig.findUnique({ where: { name } });

        if (existing) {
            await prisma.systemToolsetConfig.update({
                where: { name },
                data: {
                    enabled: true,
                    removedByUserId: null,
                    removedAt: null,
                },
            });
        } else {
            await prisma.systemToolsetConfig.create({
                data: {
                    name,
                    enabled: true,
                    addedByUserId: actor.userId,
                    addedByRole: actor.role,
                },
            });
        }

        // Reflect in the live singleton immediately
        toolsetAvailability.enableGlobally(name);
        return this.getOne(name);
    }

    /**
     * Disable a toolset. SOVEREIGN_ADMIN only.
     * Once a toolset is added, only Sovereign Admin can remove it.
     */
    static async disable(name: string, actor: { userId: string; role: string }) {
        if (actor.role !== 'SOVEREIGN_ADMIN') {
            throw new Error('Only Sovereign Admin can disable a toolset.');
        }

        const descriptor = toolsetAvailability.getDescriptor(name);
        if (!descriptor) {
            throw new Error(`Unknown toolset: ${name}`);
        }

        await prisma.systemToolsetConfig.upsert({
            where: { name },
            create: {
                name,
                enabled: false,
                addedByUserId: actor.userId,
                addedByRole: actor.role,
                removedByUserId: actor.userId,
                removedAt: new Date(),
            },
            update: {
                enabled: false,
                removedByUserId: actor.userId,
                removedAt: new Date(),
            },
        });

        // Reflect in live singleton
        toolsetAvailability.disableGlobally(name);
        return this.getOne(name);
    }

    static async getOne(name: string) {
        const all = await this.listAll();
        return all.find((t) => t.name === name) ?? null;
    }
}
