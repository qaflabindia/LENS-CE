import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { defaultLimiter } from './middleware/rateLimiter.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

import healthRoutes  from './routes/health.routes.js';
import authRoutes    from './routes/auth.routes.js';
import ingestRoutes  from './routes/ingest.routes.js';
import publicRoutes  from './routes/public.routes.js';
import meRoutes      from './routes/me.routes.js';
import adminRoutes   from './routes/admin.routes.js';
import linkedInRoutes from './routes/linkedin.routes.js';
import meLinkedInRoutes from './routes/me-linkedin.routes.js';

const app = express();

// ── Security & parsing ─────────────────────────────────────────────────────
app.use(helmet());
app.use(cors({ origin: process.env.ALLOWED_ORIGINS?.split(',') ?? '*', credentials: true }));
app.use(compression());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Request ID for log correlation
app.use((_req, res, next) => {
  res.setHeader('X-Request-Id', crypto.randomUUID());
  next();
});

// ── Global rate limit ──────────────────────────────────────────────────────
app.use(defaultLimiter);

// ── Routes ─────────────────────────────────────────────────────────────────
app.use('/',                healthRoutes);
app.use('/api/auth',        authRoutes);
app.use('/api/ingest/v1',   ingestRoutes);
app.use('/api/public',      publicRoutes);
app.use('/api/me/linkedin', meLinkedInRoutes);
app.use('/api/me',          meRoutes);
app.use('/api/admin',       adminRoutes);
app.use('/api/linkedin',    linkedInRoutes);

// ── Error handling ─────────────────────────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

export default app;
