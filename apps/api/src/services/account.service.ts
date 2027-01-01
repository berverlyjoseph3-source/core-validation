import { prisma } from '../db/client';
import { AuthService } from '../auth/services/auth.service';
import { LocalStrategy } from '../auth/strategies/local.strategy';
import { EmailService } from './email.service';
import { logger } from '../utils/logger';

export class AccountError extends Error {}

type Device = { ipAddress?: string; userAgent?: string };

export class AccountService {
  /**
   * Ends every signed-in session of a person, optionally saving a new password in the same
   * transaction. Unlike a plain logout, failure here is an error: it must not look done if it was not.
   */
  static async revokeEverything(userId: string, passwordHash?: string): Promise<void> {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { sessionsValidAfter: new Date(), passwordHash } });
      await tx.$executeRaw`UPDATE token_families SET is_revoked = true, revoked_reason = 'security' WHERE user_id = ${userId}::uuid AND is_revoked = false`;
      await tx.session.updateMany({ where: { userId, isRevoked: false }, data: { isRevoked: true } });
      if (passwordHash) {
        await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
      }
    });
    // Also clears cached token families.
    await AuthService.revokeAllUserTokens(userId, 'security');
  }

  static async updateProfile(userId: string, name: string) {
    const u = await prisma.user.update({ where: { id: userId }, data: { name } });
    return { id: u.id, email: u.email, name: u.name, avatarUrl: u.avatarUrl, planId: u.planId, role: u.role };
  }

  static async security(userId: string) {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return { hasPassword: Boolean(u.passwordHash), emailVerified: u.isEmailVerified };
  }

  static async changePassword(userId: string, current: string, next: string, device: Device) {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.passwordHash) throw new AccountError('This account signs in with an outside provider and has no password');
    if (!(await LocalStrategy.verifyPassword(current, user.passwordHash))) {
      throw new AccountError('The current password is not correct');
    }
    if (current === next) throw new AccountError('Choose a password different from the current one');

    await this.revokeEverything(userId, await LocalStrategy.hashPassword(next));
    const tokens = await AuthService.issueTokens(user, device.ipAddress, device.userAgent);
    this.notify(user.email, user.name);
    return tokens;
  }

  static async signOutOthers(userId: string, device: Device) {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await this.revokeEverything(userId);
    return AuthService.issueTokens(user, device.ipAddress, device.userAgent);
  }

  // A mail problem must not turn a completed change into an error.
  private static notify(email: string, name: string | null) {
    void EmailService.sendPasswordChangedEmail(email, name || email.split('@')[0]).catch((error) =>
      logger.error({ error }, 'Password-changed email failed'),
    );
  }
}
