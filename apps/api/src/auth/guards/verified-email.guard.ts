import { NextFunction, Response } from 'express';
import { AuthenticatedRequest } from './jwt-auth.guard';
import { UserRepository } from '../../db/repositories/user.repository';
import { logger } from '../../utils/logger';

// Lets a request through only when the signed-in account has confirmed its email address.
// Use it before anything that treats "this email is mine" as proof, such as accepting an invitation.
// The check reads the database every time: the access token cannot say whether the address
// was confirmed after it was issued.
export async function requireVerifiedEmail(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user ? await UserRepository.findById(req.user.id) : null;
    if (!user) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }
    if (!user.isEmailVerified) {
      res.status(403).json({
        success: false,
        error: 'Verify your email address first',
        code: 'EMAIL_NOT_VERIFIED',
      });
      return;
    }
    next();
  } catch (error) {
    logger.error({ error }, 'Verified-email check failed');
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}
