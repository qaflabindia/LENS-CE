import dotenv from 'dotenv';
import { createServer } from 'http';

// Load environment variables
dotenv.config();

// Import app configuration
import app from './app.js';
import { initSocket } from './lib/socket.js';
import { AgentProvisioningService } from './agents/control/agent-provisioning.service.js';
import { AgentOrchestratorService } from './services/agent-orchestrator.service.js';
import { registerOrchestrator } from './services/orchestrator-registry.js';
import { VeramoService } from './services/veramo.service.js';
import { QueueService, DEFAULT_WORKER_CONCURRENCY } from './services/queue.service.js';
import { AgentCronService } from './services/agent-cron.service.js';
import { AgentLoopService } from './services/agent-loop.service.js';
import { PlatformWatchdogService } from './services/focus.service.js';
import { initGateway } from './gateway/gateway.registry.js';
import prisma from './lib/prisma.js';
import { toolsetAvailability } from './agents/capabilities/toolset-availability.service.js';
import { LixSkillCapabilityRegistrarService } from './services/lix-skill-capability-registrar.service.js';
import { supervisionBrokerService } from './services/supervision-broker.service.js';
import { RiskModule } from './risk/risk.module.js';
import { runtimeHealthService } from './services/runtime-health.service.js';

const PORT = process.env.PORT || 3000;
const server = createServer(app);
runtimeHealthService.start();

// Initialize Socket.io
initSocket(server);

await supervisionBrokerService.initialize();

// Initialize background jobs
import { initJobs } from './jobs.js';
const agentProvisioner = new AgentProvisioningService(prisma);
const orchestrator = new AgentOrchestratorService(agentProvisioner);
registerOrchestrator(orchestrator);
// Initialize Veramo and Queue
await VeramoService.initialize();

// Read saved worker concurrency from the first org's settings (falls back to default)
const primaryOrg = await prisma.organization.findFirst({ select: { settings: true } });
const savedConcurrency = (primaryOrg?.settings as any)?.agentLoop?.workerConcurrency ?? DEFAULT_WORKER_CONCURRENCY;
QueueService.initialize(orchestrator, savedConcurrency);

// Wire cron service: initialize with the BullMQ queue + orchestrator, then
// register the execution callback into the worker, then re-hydrate from DB.
AgentCronService.initialize(QueueService.getQueue(), orchestrator);
QueueService.registerCronHandler((cronJobId) => AgentCronService.executeRun(cronJobId));
await AgentCronService.loadFromDatabase();

await new LixSkillCapabilityRegistrarService().registerPublishedSkills();

// Wire automated DOER → REVIEWER → DOER loop
AgentLoopService.initialize(orchestrator);

RiskModule.initialize(orchestrator);

// Start platform watchdog — cross-layer snapshot every 30 s
PlatformWatchdogService.initialize(orchestrator);

orchestrator.startWatchdog();

initJobs(orchestrator);

// Initialize messaging gateway (no-op if no platform credentials are set)
const gateway = initGateway();

// Forward key orchestrator events to registered platform channels
orchestrator.on('session:ended', ({ taskId, status, errorMessage }: { taskId: string; status: string; errorMessage?: string }) => {
    const eventType = status === 'COMPLETED' ? 'TASK_COMPLETED' : 'TASK_FAILED';
    const text = status === 'COMPLETED'
        ? `Task \`${taskId}\` completed.`
        : `Task \`${taskId}\` failed: ${errorMessage ?? 'unknown error'}`;
    // Org binding lookup is best-effort — notify all bindings for any org that matches
    prisma.agentSession.findFirst({ where: { taskId }, include: { task: { select: { orgId: true } } } })
        .then((s) => { if (s?.task?.orgId) gateway.notify(s.task.orgId, eventType, text); })
        .catch(() => {});
});

orchestrator.on('stale', ({ taskId }: { taskId: string }) => {
    const text = `Agent session for task \`${taskId}\` went stale and was halted.`;
    prisma.agentSession.findFirst({ where: { taskId }, include: { task: { select: { orgId: true } } } })
        .then((s) => { if (s?.task?.orgId) gateway.notify(s.task.orgId, 'SESSION_STALE', text); })
        .catch(() => {});
});

// Sync toolset state from DB (overrides env-var defaults with admin decisions)
toolsetAvailability.syncFromDb(prisma as any).catch((err) =>
    console.warn('[Toolsets] Failed to sync toolset config from DB (non-fatal):', err),
);

// Start server
server.listen(PORT, () => {
    console.log(`
  ╔═══════════════════════════════════════╗
  ║                                       ║
  ║   🚀 LENS API Server Running          ║
  ║                                       ║
  ║   Port: ${PORT}                        ║
  ║   Environment: ${process.env.NODE_ENV || 'development'}       ║
  ║   Time: ${new Date().toLocaleString()}    ║
  ║                                       ║
  ╚═══════════════════════════════════════╝
  `);
});

// Graceful shutdown
process.on('SIGTERM', () => {
    console.log('SIGTERM signal received: closing HTTP server');
    PlatformWatchdogService.stop();
    runtimeHealthService.stop();
    orchestrator.stopWatchdog();
    supervisionBrokerService.stop().catch((err) => {
        console.warn('[SupervisionBroker] Shutdown failed:', err);
    });
    server.close(() => {
        console.log('HTTP server closed');
    });
});

process.on('SIGINT', () => {
    console.log('SIGINT signal received: closing HTTP server');
    PlatformWatchdogService.stop();
    runtimeHealthService.stop();
    orchestrator.stopWatchdog();
    supervisionBrokerService.stop().catch((err) => {
        console.warn('[SupervisionBroker] Shutdown failed:', err);
    });
    server.close(() => {
        console.log('HTTP server closed');
        process.exit(0);
    });
});

export default server;
