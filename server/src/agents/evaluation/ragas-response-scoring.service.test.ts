import { describe, expect, it } from 'vitest';
import type { AgentProvider } from '../cognition/agent-provider.js';
import type { AgentRunEvent } from '../types.js';
import { RagasResponseScoringService } from './ragas-response-scoring.service.js';

function provider(events: AgentRunEvent[]): AgentProvider {
    return {
        providerKey: 'openai',
        async *run() {
            for (const event of events) yield event;
        },
    };
}

const config = {
    providerKey: 'openai',
    model: 'evaluator-model',
    settings: {},
};

describe('RagasResponseScoringService', () => {
    it('normalizes a grounded provider score', async () => {
        const scorer = new RagasResponseScoringService(provider([
            {
                type: 'text_delta',
                text: '{"answerRelevancy":0.8,"faithfulness":1.2,"contextEntityRecall":0.6}',
                at: new Date().toISOString(),
            },
            {
                type: 'done',
                response: { text: null },
                at: new Date().toISOString(),
            },
        ]), config);

        const result = await scorer.score({
            orgId: 'org-1',
            taskId: 'task-1',
            question: 'What happened?',
            answer: 'The task completed.',
            contexts: ['The task completed successfully.'],
        });

        expect(result).toMatchObject({
            status: 'scored',
            overall: 0.8,
            answerRelevancy: 0.8,
            faithfulness: 1,
            contextEntityRecall: 0.6,
            contextCount: 1,
        });
    });

    it('marks context-dependent metrics unavailable without context', async () => {
        const scorer = new RagasResponseScoringService(provider([
            {
                type: 'done',
                response: {
                    text: '{"answerRelevancy":0.75,"faithfulness":0.9,"contextEntityRecall":0.9}',
                },
                at: new Date().toISOString(),
            },
        ]), config);

        const result = await scorer.score({
            orgId: 'org-1',
            taskId: 'task-1',
            question: 'Say hello',
            answer: 'Hello',
            contexts: [],
        });

        expect(result).toMatchObject({
            status: 'scored',
            overall: 0.75,
            faithfulness: null,
            contextEntityRecall: null,
        });
    });

    it('fails open on malformed evaluator output', async () => {
        const scorer = new RagasResponseScoringService(provider([
            {
                type: 'done',
                response: { text: 'not-json' },
                at: new Date().toISOString(),
            },
        ]), config);

        await expect(scorer.score({
            orgId: 'org-1',
            taskId: 'task-1',
            question: 'Question',
            answer: 'Answer',
            contexts: ['Context'],
        })).resolves.toMatchObject({
            status: 'unavailable',
            reason: 'invalid_output',
        });
    });

    it('fails open on evaluator provider errors', async () => {
        const scorer = new RagasResponseScoringService(provider([
            {
                type: 'error',
                error: { message: 'provider unavailable' },
                at: new Date().toISOString(),
            },
        ]), config);

        await expect(scorer.score({
            orgId: 'org-1',
            taskId: 'task-1',
            question: 'Question',
            answer: 'Answer',
            contexts: ['Context'],
        })).resolves.toMatchObject({
            status: 'unavailable',
            reason: 'provider_error',
        });
    });
});
