import { Kafka, Partitioners, type Consumer, type Producer } from 'kafkajs';
import type { Prisma, SupervisionEventType } from '@prisma/client';
import { emitToOrganization } from '../lib/socket.js';
import { organizationMetricsService } from './organization-metrics.service.js';

export interface SupervisionBrokerEvent {
    eventType: SupervisionEventType;
    orgId: string;
    workflowId?: string | null;
    taskId?: string | null;
    sessionId?: string | null;
    leaseId?: string | null;
    traceId: string;
    payload?: Prisma.JsonValue | null;
    createdAt: string;
}

const DEFAULT_TOPIC = 'lens.supervision.events';
const DEFAULT_GROUP_ID = 'lens-supervision-metrics';

export class SupervisionBrokerService {
    private producer: Producer | null = null;
    private consumer: Consumer | null = null;
    private topic = process.env.SUPERVISION_EVENTS_TOPIC || DEFAULT_TOPIC;
    /** 'kafka' once Kafka connects; 'in-process' otherwise (no-op for dev/staging). */
    private mode: 'kafka' | 'in-process' = 'in-process';
    private health: 'disabled' | 'connecting' | 'healthy' | 'degraded' = 'disabled';
    private lastError: string | null = null;
    private lastTransitionAt = new Date();

    async initialize(): Promise<void> {
        if (this.producer && this.consumer) return;

        const brokers = (process.env.KAFKA_BROKERS || '')
            .split(',')
            .map((b) => b.trim())
            .filter(Boolean);

        if (brokers.length === 0) {
            this.setHealth('disabled');
            console.log('[SupervisionBroker] KAFKA_BROKERS not set — running in in-process mode');
            return;
        }

        try {
            this.setHealth('connecting');
            const kafka = new Kafka({
                clientId: process.env.KAFKA_CLIENT_ID || 'lens-supervision',
                brokers,
            });

            const admin = kafka.admin();
            await admin.connect();
            const existingTopics = await admin.listTopics();
            if (!existingTopics.includes(this.topic)) {
                await admin.createTopics({
                    waitForLeaders: true,
                    topics: [{
                        topic: this.topic,
                        numPartitions: Number(process.env.SUPERVISION_EVENTS_PARTITIONS || 12),
                        replicationFactor: Number(process.env.SUPERVISION_EVENTS_REPLICATION_FACTOR || 1),
                    }],
                });
            }
            await admin.disconnect();

            this.producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
            await this.producer.connect();

            this.consumer = kafka.consumer({
                groupId: process.env.SUPERVISION_EVENTS_GROUP_ID || DEFAULT_GROUP_ID,
            });
            this.consumer.on(this.consumer.events.CRASH, ({ payload }) => {
                const message = payload.error instanceof Error ? payload.error.message : String(payload.error);
                this.setHealth('degraded', message);
                console.error('[SupervisionBroker] Kafka consumer crashed:', message);
            });
            this.consumer.on(this.consumer.events.GROUP_JOIN, () => {
                this.setHealth('healthy');
            });
            await this.consumer.connect();
            await this.consumer.subscribe({ topic: this.topic, fromBeginning: false });
            await this.consumer.run({
                eachMessage: async ({ message }) => {
                    if (!message.value) return;
                    const event = JSON.parse(message.value.toString()) as SupervisionBrokerEvent;
                    await this.applyEvent(event);
                },
            });

            this.mode = 'kafka';
            this.setHealth('healthy');
            console.log('[SupervisionBroker] Kafka connected — topic:', this.topic);
        } catch (err) {
            console.warn('[SupervisionBroker] Kafka init failed — falling back to in-process mode:', err);
            this.mode = 'in-process';
            this.setHealth('degraded', err instanceof Error ? err.message : String(err));
        }
    }

    async publish(event: SupervisionBrokerEvent): Promise<void> {
        if (this.mode === 'in-process' || !this.producer) {
            await this.applyEvent(event);
            return;
        }
        await this.producer.send({
            topic: this.topic,
            messages: [{
                key: event.orgId,
                value: JSON.stringify(event),
                headers: {
                    eventType: event.eventType,
                    traceId: event.traceId,
                },
            }],
        });
    }

    async stop(): Promise<void> {
        await this.consumer?.disconnect();
        await this.producer?.disconnect();
        this.consumer = null;
        this.producer = null;
        this.mode = 'in-process';
        this.setHealth('disabled');
    }

    getHealth() {
        return {
            mode: this.mode,
            status: this.health,
            lastError: this.lastError,
            lastTransitionAt: this.lastTransitionAt.toISOString(),
        };
    }

    private setHealth(status: typeof this.health, error: string | null = null): void {
        this.health = status;
        this.lastError = error;
        this.lastTransitionAt = new Date();
    }

    private async applyEvent(event: SupervisionBrokerEvent): Promise<void> {
        await organizationMetricsService.apply({
            orgId: event.orgId,
            eventType: event.eventType,
            payload: event.payload && typeof event.payload === 'object' && !Array.isArray(event.payload)
                ? event.payload as Record<string, unknown>
                : null,
        });
        emitToOrganization(event.orgId, 'SUPERVISION_EVENT', event);
    }
}

export const supervisionBrokerService = new SupervisionBrokerService();
