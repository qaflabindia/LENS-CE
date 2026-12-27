import app from './app.js';
import { config } from './lib/config.js';
import prisma from './lib/prisma.js';

async function start() {
  // Verify DB connection before serving
  try {
    await prisma.$queryRaw`SELECT 1`;
    console.info('[lixedin] Database connected');
  } catch (err) {
    console.error('[lixedin] Database connection failed:', err);
    process.exit(1);
  }

  const server = app.listen(config.port, () => {
    console.info(`[lixedin] Server running on port ${config.port} (${config.nodeEnv})`);
  });

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    console.info(`[lixedin] ${signal} received — shutting down gracefully`);
    server.close(async () => {
      await prisma.$disconnect();
      console.info('[lixedin] Shutdown complete');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));
}

start().catch((err) => {
  console.error('[lixedin] Fatal startup error:', err);
  process.exit(1);
});
