import { randomUUID } from 'node:crypto';
import type { Prisma, SupervisionEventType } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { supervisionBrokerService } from './supervision-broker.service.js';

export interface PublishSupervisionEventInput {
    eventType: SupervisionEventType;
    orgId: string;
    workflowId?: string | null;
    taskId?: string | null;
    sessionId?: string | null;
    leaseId?: string | null;
    traceId?: string | null;
    payload?: Prisma.JsonValue | null;
}

export class SupervisionEventService {
    async publish(input: PublishSupervisionEventInput): Promise<void> {
        const traceId = input.traceId ?? randomUUID();
        const createdAt = new Date().toISOString();
        await prisma.supervisionEvent.create({
            data: {
                orgId: input.orgId,
                eventType: input.eventType,
                workflowId: input.workflowId ?? null,
                taskId: input.taskId ?? null,
                sessionId: input.sessionId ?? null,
                leaseId: input.leaseId ?? null,
                traceId,
                payload: input.payload ?? undefined,
            },
        });

        await supervisionBrokerService.publish({
            eventType: input.eventType,
            orgId: input.orgId,
            workflowId: input.workflowId ?? null,
            taskId: input.taskId ?? null,
            sessionId: input.sessionId ?? null,
            leaseId: input.leaseId ?? null,
            traceId,
            payload: input.payload ?? null,
            createdAt,
        });
    }

    async publishTransient(input: PublishSupervisionEventInput): Promise<void> {
        await supervisionBrokerService.publish({
            eventType: input.eventType,
            orgId: input.orgId,
            workflowId: input.workflowId ?? null,
            taskId: input.taskId ?? null,
            sessionId: input.sessionId ?? null,
            leaseId: input.leaseId ?? null,
            traceId: input.traceId ?? randomUUID(),
            payload: input.payload ?? null,
            createdAt: new Date().toISOString(),
        });
    }
}

export const supervisionEventService = new SupervisionEventService();
