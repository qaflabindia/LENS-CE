import type { Prisma } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { registerCapability, taskCapabilityRegistry } from '../agents/capabilities/capability.registry.js';
import type { AgentCapability, JsonSchemaObject } from '../agents/capabilities/capability.types.js';
import { SkillForgeService } from './skill-forge.service.js';
import { isJsonRecord } from './intelligence-exchange.types.js';

type SkillWithSteps = Prisma.SkillDefinitionGetPayload<{
    include: { steps: true };
}>;

export class LixSkillCapabilityRegistrarService {
    async registerPublishedSkills(): Promise<void> {
        const skills = await prisma.skillDefinition.findMany({
            where: { status: { in: ['PUBLISHED', 'LISTED'] } },
            include: { steps: true },
        });
        for (const skill of skills) {
            registerLixSkillCapability(skill);
        }
    }
}

export function lixSkillCapabilityName(skill: { name: string; version: string }): string {
    return `skill:${skill.name}@${skill.version}`;
}

export function registerLixSkillCapability(skill: SkillWithSteps): void {
    const capabilityName = lixSkillCapabilityName(skill);
    const capability: AgentCapability = {
        name: capabilityName,
        description: skill.description,
        inputSchema: toJsonSchema(skill.inputSchema),
        allowedRoles: ['DOER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: resolveRiskLevel(skill.requiredCapabilities),
        toolset: 'skill',
        metadata: {
            skillId: skill.id,
            skillName: skill.name,
            skillVersion: skill.version,
        },
    };

    registerCapability(capability, async (call, ctx) => {
        const service = new SkillForgeService();
        const execution = await service.executeSkill({
            orgId: call.orgId,
            id: skill.id,
            input: call.input,
            executionContext: {
                orgId: call.orgId,
                taskId: call.taskId,
                agentRole: call.agentRole,
                sessionKey: call.sessionKey,
                allowedSkills: call.allowedSkills,
                capabilityContext: ctx,
            },
        });
        return {
            ok: true,
            output: execution.output,
            metadata: {
                skillId: skill.id,
                capabilityName,
                stepCount: skill.steps.length,
            },
        };
    });
}

function resolveRiskLevel(requiredCapabilities: string[]): AgentCapability['riskLevel'] {
    let risk: AgentCapability['riskLevel'] = 'READ';
    for (const capabilityName of requiredCapabilities) {
        const capability = taskCapabilityRegistry.get(capabilityName);
        if (capability?.riskLevel === 'ADMIN') return 'ADMIN';
        if (capability?.riskLevel === 'WRITE') risk = 'WRITE';
    }
    return risk;
}

function toJsonSchema(value: unknown): JsonSchemaObject {
    if (!isJsonRecord(value)) return { type: 'object', properties: {}, additionalProperties: true };
    return value as JsonSchemaObject;
}
