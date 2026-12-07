import { app } from './app';
import { config } from './config';
import { prisma } from './db/client';
import { RedisInitService } from './services/redis-init.service';
import { RateLimitMiddleware } from './auth/middleware/rate-limit.middleware';
import { logger } from './utils/logger';

// Auth stores refresh-token families in Redis. The API still starts without it
// so /health keeps working, but login/refresh will fail until Redis is reachable.
RedisInitService.initialize().then((connected) => {
  if (connected) {
    // Share the limit counters between instances instead of keeping them in memory.
    RateLimitMiddleware.initRedis(process.env.REDIS_URL || 'redis://localhost:6379');
  } else {
    logger.warn('Redis is not available: login and token refresh will not work until REDIS_URL is reachable');
  }
});

const server = app.listen(config.port, () => {
  logger.info(`API listening on port ${config.port} (${config.nodeEnv})`);
});

// Finish in-flight requests and close the database connection before exiting.
async function shutdown(signal: string): Promise<void> {
  logger.info(`${signal} received, shutting down`);
  server.close(async () => {
    await RedisInitService.disconnect();
    await prisma.$disconnect();
    process.exit(0);
  });
  // Safety net: force exit if connections refuse to close.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
