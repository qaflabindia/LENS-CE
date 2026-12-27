import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import prisma from '../lib/prisma.js';
import { TaskService } from '../services/task.service.js';
import {
    flattenRequirements,
    proposeMappings,
    validateGrcPack,
    type GrcFrameworkPack,
} from './pack-schema.js';

const PACKS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'packs');

export class GrcPackValidationError extends Error {
    constructor(public readonly errors: string[]) {
        super(`Invalid framework pack: ${errors.join('; ')}`);
    }
}

export class GrcPackConflictError extends Error {}

export interface GrcPackImportOptions {
    createdById:          string;
    materializeControls?: boolean;
    reviewAssigneeId?:    string;
}

export interface GrcPackImportSummary {
    frameworkVersionId:       string;
    name:                     string;
    requirementCount:         number;
    proposedMappingCount:     number;
    materializedControlCount: number;
    unmatchedTemplates:       string[];
    reviewTaskId:             string | null;
}

export interface BuiltinPackInfo {
    key:     string;
    name:    string;
    version: string;
}

export class GrcPackImportService {
    static async listBuiltinPacks(): Promise<BuiltinPackInfo[]> {
        const entries = await readdir(PACKS_DIR).catch(() => [] as string[]);
        const packs: BuiltinPackInfo[] = [];
        for (const entry of entries.filter((e) => e.endsWith('.pack.json'))) {
            const raw = await readFile(path.join(PACKS_DIR, entry), 'utf8');
            const parsed = validateGrcPack(JSON.parse(raw));
            if (parsed.ok) {
                packs.push({
                    key:     entry.replace(/\.pack\.json$/, ''),
                    name:    parsed.pack.metadata.name,
                    version: parsed.pack.version,
                });
            }
        }
        return packs;
    }

    static async loadBuiltinPack(key: string): Promise<unknown | null> {
        if (!/^[a-z0-9-]+$/.test(key)) return null;
        const raw = await readFile(path.join(PACKS_DIR, `${key}.pack.json`), 'utf8').catch(() => null);
        return raw ? JSON.parse(raw) : null;
    }

    static async importPack(
        orgId: string,
        input: unknown,
        opts: GrcPackImportOptions,
    ): Promise<GrcPackImportSummary> {
        const validation = validateGrcPack(input);
        if (!validation.ok) throw new GrcPackValidationError(validation.errors);
        const pack = validation.pack;

        const existing = await prisma.grcFrameworkVersion.findUnique({
            where: {
                orgId_frameworkKey_versionLabel: {
                    orgId,
                    frameworkKey: pack.framework,
                    versionLabel: pack.version,
                },
            },
            select: { id: true },
        });
        if (existing) {
            throw new GrcPackConflictError(`${pack.framework}@${pack.version} is already imported for this organization`);
        }

        const templates = pack.controlTemplates ?? [];
        const existingControls = await prisma.grcControl.findMany({
            where:  { orgId, templateKey: { in: templates.map((t) => t.key) } },
            select: { id: true, templateKey: true },
        });
        const controlIdByTemplateKey = new Map(
            existingControls.flatMap((c) => (c.templateKey ? [[c.templateKey, c.id] as const] : [])),
        );

        const newControls = opts.materializeControls
            ? templates
                .filter((t) => !controlIdByTemplateKey.has(t.key))
                .map((t) => ({
                    id:          randomUUID(),
                    orgId,
                    templateKey: t.key,
                    name:        t.name,
                    description: t.description,
                    domain:      t.domain,
                }))
            : [];
        newControls.forEach((c) => controlIdByTemplateKey.set(c.templateKey, c.id));

        const { proposals, unmatchedTemplates } = proposeMappings(
            pack.suggestedMappings ?? [],
            controlIdByTemplateKey,
        );

        const flat = flattenRequirements(pack.requirements);
        const requirementIdByRef = new Map(flat.map((f) => [f.ref, randomUUID()]));
        const frameworkVersionId = randomUUID();

        await prisma.$transaction([
            prisma.grcFrameworkVersion.create({
                data: {
                    id:           frameworkVersionId,
                    orgId,
                    frameworkKey: pack.framework,
                    versionLabel: pack.version,
                    name:         pack.metadata.name,
                    authority:    pack.metadata.authority ?? null,
                    domain:       pack.metadata.domain ?? null,
                },
            }),
            ...(newControls.length > 0 ? [prisma.grcControl.createMany({ data: newControls })] : []),
            prisma.grcRequirement.createMany({
                data: flat.map((f) => ({
                    id:                 requirementIdByRef.get(f.ref)!,
                    orgId,
                    frameworkVersionId,
                    parentId:           f.parentRef ? requirementIdByRef.get(f.parentRef)! : null,
                    ref:                f.ref,
                    title:              f.title,
                    text:               f.text,
                })),
            }),
            ...(proposals.length > 0 ? [prisma.grcControlRequirementMap.createMany({
                data: proposals.map((p) => ({
                    orgId,
                    controlId:     p.controlId,
                    requirementId: requirementIdByRef.get(p.requirementRef)!,
                    strength:      p.strength,
                })),
            })] : []),
        ]);

        const reviewTaskId = opts.reviewAssigneeId
            ? await this.dispatchMappingReview(orgId, opts.createdById, opts.reviewAssigneeId, frameworkVersionId, pack, proposals.length)
            : null;

        return {
            frameworkVersionId,
            name:                     pack.metadata.name,
            requirementCount:         flat.length,
            proposedMappingCount:     proposals.length,
            materializedControlCount: newControls.length,
            unmatchedTemplates,
            reviewTaskId,
        };
    }

    private static async dispatchMappingReview(
        orgId: string,
        createdById: string,
        assigneeId: string,
        frameworkVersionId: string,
        pack: GrcFrameworkPack,
        proposalCount: number,
    ): Promise<string> {
        const task = await TaskService.createRequest(orgId, createdById, {
            title:       `Confirm suggested mappings — ${pack.metadata.name}`,
            description: `${proposalCount} suggested control-to-requirement mappings await review for ${pack.metadata.name}. Confirm or reject each; coverage recomputes as confirmations land.`,
            type:        'ADHOC',
            priority:    'HIGH',
            assignedTo:  assigneeId,
        });
        if (!('id' in task)) {
            throw new Error('Mapping review dispatch must create a one-off task, not a schedule');
        }
        await prisma.grcDispatch.create({
            data: {
                orgId,
                taskId:      task.id,
                subjectType: 'MAPPING_REVIEW',
                subjectId:   frameworkVersionId,
            },
        });
        return task.id;
    }
}
