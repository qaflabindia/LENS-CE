import { startGrcAnchorWorker, stopGrcAnchorWorker } from './grc-anchor.queue.js';
import { GrcFindingService } from './grc-finding.service.js';
import { startGrcFreshnessScan, stopGrcFreshnessScan } from './grc-freshness.queue.js';

interface SessionEndedEmitter {
    on(event: 'session:ended', listener: (payload: { taskId: string }) => void): unknown;
}

/**
 * Risk module bootstrap (docs/risk-module-lens-adaptation.md).
 * Workers only act on data that flag-gated module code produced, and the
 * freshness scan filters to orgs with `settings.risk.enabled`, so starting
 * them unconditionally keeps orgs with the flag unset at zero effect.
 */
export class RiskModule {
    static initialize(orchestrator?: SessionEndedEmitter): void {
        startGrcAnchorWorker();
        startGrcFreshnessScan().catch((err) =>
            console.error('[RiskModule] Failed to start freshness scan:', err),
        );
        const findings = new GrcFindingService();
        orchestrator?.on('session:ended', ({ taskId }) => {
            findings.handleTaskSessionEnded(taskId).catch((err) =>
                console.error('[RiskModule] Remediation session:ended handling failed:', err),
            );
        });
    }

    static async stop(): Promise<void> {
        await stopGrcFreshnessScan();
        await stopGrcAnchorWorker();
    }
}
