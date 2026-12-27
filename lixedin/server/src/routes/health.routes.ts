import { Router } from 'express';
import prisma from '../lib/prisma.js';

const router = Router();

router.get('/health', async (_req, res) => {
  let dbStatus = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    dbStatus = 'error';
  }

  const status = dbStatus === 'ok' ? 'ok' : 'degraded';
  res.status(status === 'ok' ? 200 : 503).json({
    status,
    db: dbStatus,
    version: '1.0.0',
    uptime: Math.floor(process.uptime()),
    ts: new Date().toISOString(),
  });
});

export default router;
