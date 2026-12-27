import prisma from '../lib/prisma.js';
import { GRC_LEDGER_EVENTS } from './constants.js';
import { GrcAttestationService, hashCanonical } from './grc-attestation.service.js';

export class GrcMappingService {
    constructor(private readonly attestation = new GrcAttestationService()) {}

    async list(orgId: string, frameworkVersionId: string, status?: 'PROPOSED' | 'CONFIRMED' | 'REJECTED') {
        return prisma.grcControlRequirementMap.findMany({
            where: {
                orgId,
                requirement: { frameworkVersionId },
                ...(status ? { status } : {}),
            },
            include: {
                control:     { select: { id: true, name: true, status: true, templateKey: true } },
                requirement: { select: { id: true, ref: true, title: true } },
            },
            orderBy: { createdAt: 'asc' },
        });
    }

    async confirm(orgId: string, mapId: string, userId: string) {
        const map = await prisma.grcControlRequirementMap.findFirst({ where: { id: mapId, orgId } });
        if (!map) return null;
        if (map.status === 'CONFIRMED') return map;

        const updated = await prisma.grcControlRequirementMap.update({
            where: { id: map.id },
            data:  { status: 'CONFIRMED', confirmedById: userId },
        });

        const result = await this.attestation.attest({
            orgId,
            eventType:     GRC_LEDGER_EVENTS.MAPPING_CONFIRMED,
            subject:       { entity: 'mapping', id: map.id },
            previousState: map.status,
            newState:      'CONFIRMED',
            maker:         userId,
            actor:         'HUMAN_PROXY',
            riskLevel:     'LOW',
            payloadHash:   hashCanonical({
                controlId:     map.controlId,
                requirementId: map.requirementId,
                strength:      map.strength,
            }),
        });
        if (result?.mode === 'direct' && result.dltTxId) {
            return prisma.grcControlRequirementMap.update({
                where: { id: map.id },
                data:  { dltTxId: result.dltTxId },
            });
        }
        return updated;
    }

    async reject(orgId: string, mapId: string, userId: string) {
        const map = await prisma.grcControlRequirementMap.findFirst({ where: { id: mapId, orgId } });
        if (!map) return null;
        return prisma.grcControlRequirementMap.update({
            where: { id: map.id },
            data:  { status: 'REJECTED', confirmedById: userId },
        });
    }
}
