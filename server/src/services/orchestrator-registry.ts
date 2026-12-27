/**
 * Orchestrator singleton registry.
 *
 * Holds the AgentOrchestratorService singleton so it can be shared across
 * modules without introducing circular imports.
 */

import type { AgentOrchestratorService } from './agent-orchestrator.service.js';

let orchestrator: AgentOrchestratorService | null = null;

export const registerOrchestrator = (instance: AgentOrchestratorService): void => {
    orchestrator = instance;
};

export const getOrchestrator = (): AgentOrchestratorService | null => {
    return orchestrator;
};
