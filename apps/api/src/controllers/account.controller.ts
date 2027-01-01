import { Response } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { ChangePasswordDtoSchema } from '../auth/dto/auth.dto';
import { AccountError, AccountService } from '../services/account.service';
import { respondWithError } from '../utils/controller-errors';

const ProfileSchema = z.object({ name: z.string().trim().min(1).max(100) }).strict();
const device = (req: AuthenticatedRequest) => ({ ipAddress: req.ip, userAgent: req.headers['user-agent'] });

// Every action applies to the signed-in person: no user id is ever read from the request.
function handle(context: string, work: (req: AuthenticatedRequest) => Promise<unknown>) {
  return async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      res.json({ success: true, data: await work(req) });
    } catch (error) {
      // 400, not 401: a wrong current password must not sign the person out.
      if (error instanceof AccountError) {
        res.status(400).json({ success: false, error: error.message });
        return;
      }
      respondWithError(res, error, context);
    }
  };
}

export class AccountController {
  static security = handle('Failed to load account', (req) => AccountService.security(req.user!.id));
  static updateProfile = handle('Failed to update profile', (req) =>
    AccountService.updateProfile(req.user!.id, ProfileSchema.parse(req.body).name),
  );
  static changePassword = handle('Failed to change password', (req) => {
    const input = ChangePasswordDtoSchema.parse(req.body);
    return AccountService.changePassword(req.user!.id, input.currentPassword, input.newPassword, device(req));
  });
  static signOutOthers = handle('Failed to sign out other devices', (req) =>
    AccountService.signOutOthers(req.user!.id, device(req)),
  );
}
