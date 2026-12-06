import { Router } from 'express';
import { prisma } from '../db/client';
import { logger } from '../utils/logger';

const router = Router();

async function isDatabaseReachable(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch (error) {
    logger.error({ error }, 'Database health check failed');
    return false;
  }
}

// GET /health - quick status for humans and uptime monitors.
// Always answers 200 so you can see the API is up even when the database is not.
router.get('/', async (_req, res) => {
  const databaseUp = await isDatabaseReachable();

  res.json({
    status: databaseUp ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    environment: process.env.NODE_ENV || 'development',
    services: {
      database: databaseUp ? 'connected' : 'unavailable',
    },
  });
});

// GET /health/ready - readiness probe for Docker/Kubernetes.
// Answers 503 until the database responds, so traffic is not routed too early.
router.get('/ready', async (_req, res) => {
  const databaseUp = await isDatabaseReachable();
  res.status(databaseUp ? 200 : 503).json({ ready: databaseUp });
});

export default router;
