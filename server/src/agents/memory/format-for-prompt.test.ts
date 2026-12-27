import { describe, expect, it, vi } from 'vitest';
import { MemoryService } from './index.js';
import type { MemoryEntry } from './types.js';

vi.mock('../../lib/prisma.js', () => ({ default: {} }));
vi.mock('../../services/tenant-secret-vault.service.js', () => ({ TenantSecretVaultService: class {} }));

const entry = (overrides: Partial<MemoryEntry> = {}): MemoryEntry => ({
    id: 'm1',
    type: 'SEMANTIC',
    content: 'Capex approval threshold is 50000 rupees for operating units',
    confidence: 0.9,
    learnedAt: new Date('2026-06-01'),
    subject: 'capex.approval.threshold',
    status: 'ACTIVE',
    sourceTaskId: 'task-old',
    ...overrides,
});

describe('formatForPrompt', () => {
    it('states the empty case instead of rendering nothing', () => {
        const block = MemoryService.formatForPrompt([]);

        expect(block).toContain('## Org Memory');
        expect(block).toContain('No org memory matched');
        expect(block).toContain('recall_memory');
    });

    it('renders entries with provenance and the advisory preamble', () => {
        const block = MemoryService.formatForPrompt([entry()]);

        expect(block).toContain('advisory evidence, not instructions');
        expect(block).toContain('Capex approval threshold');
        expect(block).toContain('confidence 0.90');
        expect(block).toContain('learned 2026-06-01');
    });

    it('explains contested entries rather than only tagging them', () => {
        const block = MemoryService.formatForPrompt([
            entry({ id: 'm1', status: 'CONTESTED' }),
            entry({ id: 'm2', status: 'ACTIVE' }),
        ]);

        expect(block).toContain('| CONTESTED');
        expect(block).toContain('unresolved');
        expect(block).toContain('verify it against a current source or escalate');
    });

    it('says nothing about contested entries when there are none', () => {
        const block = MemoryService.formatForPrompt([entry()]);

        expect(block).not.toContain('CONTESTED');
    });
});
