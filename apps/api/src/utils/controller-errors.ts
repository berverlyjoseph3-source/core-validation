import { Response } from 'express';
import { ZodError } from 'zod';
import { ConflictError, ForbiddenError, NotFoundError } from '../services/team.errors';
import { logger } from './logger';

/**
 * Turns an error thrown by a service into the HTTP answer. Known business errors keep their
 * message; anything else is a fault, which is logged and reported without details.
 */
export function respondWithError(res: Response, error: unknown, context: string): void {
  if (error instanceof ZodError) {
    res.status(400).json({ success: false, error: 'Validation failed', code: 'VALIDATION_ERROR', details: error.issues });
    return;
  }
  if (error instanceof ForbiddenError) {
    res.status(403).json({ success: false, error: error.message });
    return;
  }
  if (error instanceof NotFoundError) {
    res.status(404).json({ success: false, error: error.message });
    return;
  }
  if (error instanceof ConflictError) {
    res.status(409).json({ success: false, error: error.message });
    return;
  }
  logger.error({ error }, context);
  res.status(500).json({ success: false, error: 'Internal server error' });
}
