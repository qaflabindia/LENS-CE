import express, { Application, Request, Response, NextFunction } from 'express';
import path from 'node:path';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import RedisStore from 'rate-limit-redis';
import Redis from 'ioredis';
import compression from 'compression';

// Middleware
import { errorHandler } from './middleware/errorHandler.js';
import { logger } from './middleware/logger.js';

// Routes
import authRoutes from './routes/auth.routes.js';
import userRoutes from './routes/users.routes.js';
import taskRoutes from './routes/tasks.routes.js';
import teamRoutes from './routes/teams.routes.js';
import reportRoutes from './routes/reports.routes.js';
import organizationRoutes from './routes/organization.routes.js';
import schedulerRoutes from './routes/scheduler.routes.js';
import notificationRoutes from './routes/notifications.routes.js';
import projectRoutes from './routes/projects.routes.js';
import agentRoutes from './routes/agents.routes.js';
import adminRoutes from './routes/admin.routes.js';
import workflowDesignRoutes from './routes/workflow-design.routes.js';
import gatewayRoutes from './routes/gateway.routes.js';
import agentCronRoutes from './routes/agent-cron.routes.js';
import agentMemoryRoutes from './routes/agent-memory.routes.js';
import workforceRoutes from './routes/workforce.routes.js';
import platformRoutes from './routes/platform.routes.js';
import skillsRoutes from './routes/skills.routes.js';
import intelligenceExchangeRoutes from './routes/intelligence-exchange.routes.js';
import lixRoutes from './routes/lix.routes.js';
import lixedinPublicSyncRoutes from './routes/lixedin-public-sync.routes.js';
import licenseRoutes from './licensing/routes.js';
import toolsetRoutes from './routes/toolset.routes.js';
import toolsHubRoutes from './routes/tools-hub.routes.js';
import policyHubRoutes from './routes/policy-hub.routes.js';
import agentPersonaRoutes from './routes/agent-persona.routes.js';
import agentWakeupRoutes from './routes/agent-wakeup.routes.js';
import workspaceRoutes from './routes/workspace.routes.js';
import subscriptionRoutes from './routes/subscription.routes.js';
import deviceTrustRoutes from './routes/device-trust.routes.js';
import holidayRoutes from './routes/holiday.routes.js';
import grcRoutes from './risk/grc.routes.js';
import { protect } from './middleware/auth.middleware.js';
import { ensureTenantSharedPaths } from './agents/capabilities/handlers/shared-paths.js';
import { DeviceTrustService } from './services/device-trust.service.js';
import { supervisionBrokerService } from './services/supervision-broker.service.js';
import { runtimeHealthService } from './services/runtime-health.service.js';

const app: Application = express();

// Enable trust proxy for Nginx / SSL / Load Balancers
app.set('trust proxy', 1);

// Gzip compression for high-concurrency performance
app.use(compression());

// ============================================
// SECURITY MIDDLEWARE
// ============================================

// Helmet - Security headers
app.use(helmet());

const configuredClientOrigin = process.env.CLIENT_URL || 'http://localhost:5173';
const extraOrigins = (process.env.EXTRA_CORS_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean);
const allowedClientOrigins = new Set([
    configuredClientOrigin,
    configuredClientOrigin.replace('localhost', '127.0.0.1'),
    configuredClientOrigin.replace('127.0.0.1', 'localhost'),
    // allow Vite preview server on alternate port during local development
    'http://localhost:5174',
    'http://127.0.0.1:5174',
    // allow LixedIn Exchange UI to call LENS API (SSO)
    'http://localhost:4002',
    'http://127.0.0.1:4002',
    ...extraOrigins,
]);

// CORS - Cross-Origin Resource Sharing
app.use(cors({
    origin: (origin, callback) => {
        if (!origin || allowedClientOrigins.has(origin)) {
            callback(null, true);
            return;
        }
        callback(new Error('CORS origin not allowed'));
    },
    credentials: true,
}));

// Rate limiting - Redis-backed for production, Memory for development
let limiterStore: any = undefined;

if (process.env.NODE_ENV === 'production' && process.env.REDIS_URL) {
    try {
        const redisClient = new Redis(process.env.REDIS_URL);
        limiterStore = new RedisStore({
            // @ts-expect-error - ioredis compatibility
            sendCommand: (...args: string[]) => redisClient.call(...args),
        });
    } catch {
        console.warn('⚠️  Redis Rate Limiter initialization failed. Falling back to Memory.');
    }
}

const limiter = rateLimit({
    windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || (15 * 60 * 1000)),
    max: Number(process.env.RATE_LIMIT_MAX || 10000),
    message: 'Operational limit exceeded. Please retry after the cooling period.',
    store: limiterStore, // Defaults to MemoryStore if undefined
});
const isRateLimitEnabled = process.env.RATE_LIMIT_ENABLED
    ? process.env.RATE_LIMIT_ENABLED === 'true'
    : process.env.NODE_ENV === 'production';

if (isRateLimitEnabled) {
    app.use('/api/', limiter);
}

// ============================================
// BODY PARSING
// ============================================

// Capture raw body for HMAC-SHA256 webhook verification before JSON parse
app.use(['/api/gateway/webhooks/slack', '/api/gateway/webhooks/whatsapp'], express.json({
    limit: '10mb',
    verify: (req: any, _res, buf) => { req.rawBody = buf; },
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ============================================
// LOGGING
// ============================================

app.use(logger);

// ============================================
// HEALTH CHECK
// ============================================

app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
        status: 'ok',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        environment: process.env.NODE_ENV || 'development',
        dependencies: {
            supervisionBroker: supervisionBrokerService.getHealth(),
            eventLoop: runtimeHealthService.getSnapshot(),
        },
    });
});

app.get('/health/ready', (_req: Request, res: Response) => {
    const broker = supervisionBrokerService.getHealth();
    const eventLoop = runtimeHealthService.getSnapshot();
    const ready = broker.status !== 'connecting' && broker.status !== 'degraded' && !eventLoop.degraded;
    res.status(ready ? 200 : 503).json({
        status: ready ? 'ready' : 'degraded',
        dependencies: { supervisionBroker: broker, eventLoop },
    });
});

app.get('/', (_req: Request, res: Response) => {
    res.status(200).json({
        message: '🚀 LENS API Server',
        version: '1.0.0',
        documentation: '/api-docs',
    });
});

// ============================================
// API ROUTES
// ============================================

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/organizations', organizationRoutes);
app.use('/api/scheduler', schedulerRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/agents', agentRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/workflow-design', workflowDesignRoutes);
app.use('/api/gateway', gatewayRoutes);
app.use('/api/agent-cron', agentCronRoutes);
app.use('/api/agent-memory', agentMemoryRoutes);
app.use('/api/workforce', workforceRoutes);
app.use('/api/platform', platformRoutes);
app.use('/api/skills', skillsRoutes);
app.use('/api/intelligence-exchange', intelligenceExchangeRoutes);
app.use('/api/lix/public-sync', lixedinPublicSyncRoutes);
app.use('/api/lix', lixRoutes);
app.use('/api/licenses', licenseRoutes);
app.use('/api/toolsets', toolsetRoutes);
app.use('/api/tools-hub', toolsHubRoutes);
app.use('/api/policies', policyHubRoutes);
app.use('/api/workspace', workspaceRoutes);
app.use('/api/agents/personas', agentPersonaRoutes);
app.use('/api/agent-personas',  agentPersonaRoutes);
app.use('/api/agent-wakeups',   agentWakeupRoutes);
app.use('/api/subscriptions',   subscriptionRoutes);
app.use('/api/device-trust',    deviceTrustRoutes);
app.use('/api/holiday-sets',    holidayRoutes);
app.use('/api/grc',             grcRoutes);

app.get('/api/shared/exports/:filename', protect, async (req: Request, res: Response, next: NextFunction) => {
    const filename = path.basename(req.params.filename); // strip any path traversal
    try {
        DeviceTrustService.rejectPlaintextMobileDownload(req);
        const { exports } = await ensureTenantSharedPaths(req.user!.orgId);
        res.sendFile(filename, { root: exports }, (err) => {
            if (err) next(err);
        });
    } catch (err) {
        next(err);
    }
});

// ============================================
// 404 HANDLER
// ============================================

app.use((req: Request, res: Response) => {
    res.status(404).json({
        error: 'Not Found',
        message: `Route ${req.method} ${req.path} not found`,
    });
});

// ============================================
// ERROR HANDLER
// ============================================

app.use(errorHandler);

export default app;
