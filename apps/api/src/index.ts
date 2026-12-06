import { app } from './app';
import { config } from './config';
import { prisma } from './db/client';
import { logger } from './utils/logger';

const server = app.listen(config.port, () => {
  logger.info(`API listening on port ${config.port} (${config.nodeEnv})`);
});

// Finish in-flight requests and close the database connection before exiting.
async function shutdown(signal: string): Promise<void> {
  logger.info(`${signal} received, shutting down`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  // Safety net: force exit if connections refuse to close.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
