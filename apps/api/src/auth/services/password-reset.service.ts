import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { addHours } from 'date-fns';
import { prisma } from '../../db/client';
import { UserRepository } from '../../db/repositories/user.repository';
import { logger } from '../../utils/logger';
import { authConfig } from '../../config/auth.config';
import { EmailService } from '../../services/email.service';

export interface PasswordResetResult {
  success: boolean;
  error?: string;
  message?: string;
}

export interface EmailVerificationResult {
  success: boolean;
  error?: string;
}

export interface VerificationIssueResult {
  tokenCreated: boolean;
  delivered: boolean;
  token?: string;
  reason?: 'token_creation_failed' | 'delivery_failed';
}

export type ResendOutcome =
  | { outcome: 'sent' }
  | { outcome: 'already_verified' }
  | { outcome: 'no_account' }
  | { outcome: 'failed'; reason?: string };

export const GENERIC_RESEND_MESSAGE = 'If your account needs verification, a new link has been sent.';

export class PasswordResetService {
  /**
   * Generate a secure random token
   */
  static generateToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  /**
   * Hash a token for storage (optional, for extra security)
   */
  static hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  /**
   * Create password reset token for a user
   */
  static async createPasswordResetToken(email: string): Promise<PasswordResetResult> {
    try {
      // Find user by email
      const user = await UserRepository.findByEmail(email);
      if (!user) {
        // Don't reveal that user doesn't exist for security
        logger.info({ email }, 'Password reset requested for non-existent user');
        return {
          success: true,
          message: 'If an account exists with that email, you will receive a password reset link.',
        };
      }

      // Check if user has email/password auth (not just OAuth)
      if (!user.passwordHash) {
        logger.info({ userId: user.id, email }, 'Password reset requested for OAuth-only user');
        return {
          success: true,
          message: 'If an account exists with that email, you will receive a password reset link.',
        };
      }

      // Invalidate any existing reset tokens for this user
      await prisma.passwordResetToken.updateMany({
        where: {
          userId: user.id,
          usedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: {
          expiresAt: new Date(), // Expire existing tokens
        },
      });

      // Create new reset token
      const token = this.generateToken();
      const expiresAt = addHours(new Date(), 1); // 1 hour expiry

      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          token,
          expiresAt,
        },
      });

      // Send email with reset link
      const resetLink = `${process.env.APP_URL}/reset-password?token=${token}&email=${encodeURIComponent(email)}`;
      
      await EmailService.sendPasswordResetEmail(
        email,
        user.name || email.split('@')[0],
        resetLink,
        1
      );

      logger.info({ userId: user.id, email }, 'Password reset token created and email sent');

      return {
        success: true,
        message: 'If an account exists with that email, you will receive a password reset link.',
      };
    } catch (error) {
      logger.error({ error, email }, 'Failed to create password reset token');
      return {
        success: false,
        error: 'Unable to process password reset request. Please try again later.',
      };
    }
  }

  /**
   * Reset password using token
   */
  static async resetPassword(token: string, newPassword: string): Promise<PasswordResetResult> {
    try {
      // Find valid token
      const resetToken = await prisma.passwordResetToken.findFirst({
        where: {
          token,
          usedAt: null,
          expiresAt: { gt: new Date() },
        },
        include: {
          user: true,
        },
      });

      if (!resetToken) {
        logger.warn({ tokenPrefix: token.substring(0, 8) }, 'Invalid or expired password reset token');
        return {
          success: false,
          error: 'Invalid or expired reset token. Please request a new password reset.',
        };
      }

      // Validate password strength
      const { LocalStrategy } = await import('../strategies/local.strategy');
      const passwordValidation = LocalStrategy.validatePasswordStrength(newPassword);
      
      if (!passwordValidation.valid) {
        return {
          success: false,
          error: passwordValidation.errors[0],
        };
      }

      // Hash new password
      const hashedPassword = await LocalStrategy.hashPassword(newPassword);

      // Update user password
      await prisma.user.update({
        where: { id: resetToken.userId },
        data: {
          passwordHash: hashedPassword,
          updatedAt: new Date(),
        },
      });

      // Mark token as used
      await prisma.passwordResetToken.update({
        where: { id: resetToken.id },
        data: {
          usedAt: new Date(),
        },
      });

      // Revoke all sessions for security (force re-login)
      await prisma.session.updateMany({
        where: {
          userId: resetToken.userId,
          isRevoked: false,
        },
        data: {
          isRevoked: true,
        },
      });

      // Send confirmation email
      await EmailService.sendPasswordChangedEmail(
        resetToken.user.email,
        resetToken.user.name || resetToken.user.email.split('@')[0]
      );

      logger.info({ userId: resetToken.userId }, 'Password reset successfully');

      return {
        success: true,
        message: 'Password has been reset successfully. Please login with your new password.',
      };
    } catch (error) {
      logger.error({ error, tokenPrefix: token.substring(0, 8) }, 'Failed to reset password');
      return {
        success: false,
        error: 'Unable to reset password. Please try again later.',
      };
    }
  }

  /**
   * Create email verification token for new user
   */
  /** Verification links carry the raw token; only its SHA-256 hash is stored. */
  private static hashVerificationToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  /**
   * Creates a fresh verification link for an account and emails it.
   *
   * The new link starts INACTIVE (already expired) and only becomes valid once the email carrying it
   * was really sent. Activating it and retiring the older links happens in one transaction under a
   * lock on the account, so:
   *  - if sending fails the new link is thrown away and the links the person already received stay valid;
   *  - a link nobody received is never valid;
   *  - two requests at the same moment cannot cancel each other out: they take turns, the last one to be
   *    activated stays valid, and exactly one link is valid at the end.
   *
   * The link opens a confirmation page on the website, where the person presses a button. Opening it
   * changes nothing, so mail scanners that open every link cannot use the token up.
   */
  static async issueEmailVerification(userId: string, email: string): Promise<VerificationIssueResult> {
    const token = this.generateToken();
    let tokenId: string;
    try {
      // Only a hash is stored, so a copy of the database cannot be used to verify an address.
      const saved = await prisma.emailVerificationToken.create({
        data: { userId, email, token: this.hashVerificationToken(token), expiresAt: new Date() }, // inactive until delivered
        select: { id: true },
      });
      tokenId = saved.id;
    } catch (error) {
      logger.error({ error, userId }, 'Failed to create email verification token');
      return { tokenCreated: false, delivered: false, reason: 'token_creation_failed' };
    }

    const verificationLink = `${process.env.APP_URL}/verify-email?token=${token}`;
    let delivered = false;
    try {
      const sent = await EmailService.sendEmailVerification(email, email.split('@')[0], verificationLink, 7);
      delivered = sent.success;
      if (!sent.success) logger.error({ userId, reason: sent.error }, 'Verification email was not delivered');
    } catch (error) {
      logger.error({ error, userId }, 'Verification email was not delivered');
    }

    if (!delivered) {
      await prisma.emailVerificationToken.deleteMany({ where: { id: tokenId } }).catch((error) => {
        logger.error({ error, userId }, 'Could not discard an undelivered verification token');
      });
      return { tokenCreated: true, delivered: false, token, reason: 'delivery_failed' };
    }

    try {
      await prisma.$transaction(async (tx) => {
        // Taking turns per account: whoever gets the lock second sees the first one's activation.
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
        const now = new Date();
        await tx.emailVerificationToken.updateMany({
          where: { userId, usedAt: null, expiresAt: { gt: now }, NOT: { id: tokenId } },
          data: { expiresAt: now },
        });
        await tx.emailVerificationToken.update({ where: { id: tokenId }, data: { expiresAt: addHours(now, 168) } }); // 7 days
      });
    } catch (error) {
      // The email is out but its link could not be activated: report it, the person can ask again.
      logger.error({ error, userId }, 'Could not activate the verification link that was sent');
      return { tokenCreated: true, delivered: false, reason: 'token_creation_failed' };
    }

    logger.info({ userId }, 'Email verification link sent');
    return { tokenCreated: true, delivered: true, token };
  }

  /**
   * Convenience wrapper that returns the raw token of a link that was saved AND sent (null otherwise).
   * Use issueEmailVerification when the reason for a failure matters.
   */
  static async createEmailVerificationToken(userId: string, email: string): Promise<string | null> {
    const issued = await this.issueEmailVerification(userId, email);
    return issued.tokenCreated && issued.delivered ? issued.token ?? null : null;
  }

  /**
   * Verify email using token
   */
  static async verifyEmail(token: unknown): Promise<EmailVerificationResult> {
    // The same answer for every kind of failure, so the response does not reveal which part was wrong.
    const invalid: EmailVerificationResult = {
      success: false,
      error: 'Invalid or expired verification link. Please request a new one.',
    };
    if (typeof token !== 'string' || token.length < 20 || token.length > 200) return invalid;

    try {
      const record = await prisma.emailVerificationToken.findFirst({ where: { token: this.hashVerificationToken(token) } });
      if (!record) {
        logger.warn({ tokenPrefix: token.substring(0, 8) }, 'Unknown email verification token');
        return invalid;
      }

      // Expiry, single use and the account's current address are all checked again inside the claim.
      const claimed = await this.claimVerificationToken(record.id, record.userId, record.email);
      if (!claimed) {
        logger.warn({ userId: record.userId }, 'Email verification token was rejected');
        return invalid;
      }

      logger.info({ userId: record.userId }, 'Email verified successfully');
      return { success: true };
    } catch (error) {
      logger.error({ error }, 'Failed to verify email');
      return { success: false, error: 'Unable to verify email. Please try again later.' };
    }
  }

  /**
   * Uses a verification token and marks the account verified, as ONE atomic step.
   *
   * Both conditions live inside the transaction, so nothing that changed since the token was
   * looked up can slip through:
   *  - the token must still be unused and unexpired (two requests cannot both consume it);
   *  - the account's address must still be the one the token was issued for.
   * If either fails, the transaction is rolled back, so a token is never consumed without the
   * account being verified.
   */
  static async claimVerificationToken(tokenId: string, userId: string, email: string): Promise<boolean> {
    class ClaimRejected extends Error {}
    try {
      await prisma.$transaction(async (tx) => {
        const now = new Date();
        const used = await tx.emailVerificationToken.updateMany({
          where: { id: tokenId, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        if (used.count !== 1) throw new ClaimRejected();

        const verified = await tx.user.updateMany({
          where: { id: userId, email: { equals: email, mode: 'insensitive' } },
          data: { isEmailVerified: true, emailVerifiedAt: now },
        });
        if (verified.count !== 1) throw new ClaimRejected(); // undoes the token claim above
      });
      return true;
    } catch (error) {
      if (error instanceof ClaimRejected) return false;
      throw error;
    }
  }

  /**
   * Sends a new verification link and says what happened, internally.
   * Use describeResendOutcome to turn the outcome into what the user is told.
   */
  static async resendVerification(email: string): Promise<ResendOutcome> {
    try {
      const user = await UserRepository.findByEmail(email);
      if (!user) return { outcome: 'no_account' };
      if (user.isEmailVerified) return { outcome: 'already_verified' };

      const issued = await this.issueEmailVerification(user.id, user.email);
      if (!issued.tokenCreated || !issued.delivered) {
        return { outcome: 'failed', reason: issued.reason };
      }
      return { outcome: 'sent' };
    } catch (error) {
      logger.error({ error }, 'Failed to resend verification');
      return { outcome: 'failed', reason: 'unexpected_error' };
    }
  }

  /**
   * What the user is told. For someone asking about their OWN signed-in account the answer can be
   * specific (they already know the account exists). For anything reachable without signing in,
   * every outcome gets the same answer so nobody can learn whether an address has an account or
   * whether it is already verified.
   */
  static describeResendOutcome(
    result: ResendOutcome,
    audience: 'own_account' | 'anonymous',
  ): { status: number; body: { success: boolean; message?: string; error?: string; code?: string } } {
    if (audience === 'anonymous') {
      return { status: 200, body: { success: true, message: GENERIC_RESEND_MESSAGE } };
    }
    switch (result.outcome) {
      case 'sent':
        return { status: 200, body: { success: true, message: 'A new verification link has been sent to your email address.' } };
      case 'already_verified':
        return { status: 200, body: { success: true, message: 'Your email address is already verified.' } };
      case 'no_account':
        // A signed-in user whose account no longer exists: treat like an expired session.
        return { status: 401, body: { success: false, error: 'Unauthorized' } };
      default:
        // The failure itself was logged where it happened; the user can simply try again.
        return {
          status: 503,
          body: {
            success: false,
            error: 'We could not send the verification email right now. Please try again in a few minutes.',
            code: 'VERIFICATION_EMAIL_FAILED',
          },
        };
    }
  }

  /**
   * Change password for authenticated user
   */
  static async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<PasswordResetResult> {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { passwordHash: true, email: true, name: true },
      });

      if (!user || !user.passwordHash) {
        return {
          success: false,
          error: 'Account does not have a password set. Use "Forgot Password" to create one.',
        };
      }

      // Verify current password
      const { LocalStrategy } = await import('../strategies/local.strategy');
      const isValid = await LocalStrategy.verifyPassword(currentPassword, user.passwordHash);

      if (!isValid) {
        return {
          success: false,
          error: 'Current password is incorrect.',
        };
      }

      // Validate new password strength
      const passwordValidation = LocalStrategy.validatePasswordStrength(newPassword);
      
      if (!passwordValidation.valid) {
        return {
          success: false,
          error: passwordValidation.errors[0],
        };
      }

      // Hash and update new password
      const hashedPassword = await LocalStrategy.hashPassword(newPassword);
      
      await prisma.user.update({
        where: { id: userId },
        data: {
          passwordHash: hashedPassword,
          updatedAt: new Date(),
        },
      });

      // Send confirmation email
      await EmailService.sendPasswordChangedEmail(
        user.email,
        user.name || user.email.split('@')[0]
      );

      logger.info({ userId }, 'Password changed successfully');

      return {
        success: true,
        message: 'Password changed successfully.',
      };
    } catch (error) {
      logger.error({ error, userId }, 'Failed to change password');
      return {
        success: false,
        error: 'Unable to change password. Please try again later.',
      };
    }
  }

  /**
   * Clean up expired tokens (run by cron)
   */
  static async cleanupExpiredTokens(): Promise<{ passwordTokens: number; emailTokens: number }> {
    try {
      const now = new Date();
      
      const passwordTokensDeleted = await prisma.passwordResetToken.deleteMany({
        where: {
          expiresAt: { lt: now },
        },
      });
      
      const emailTokensDeleted = await prisma.emailVerificationToken.deleteMany({
        where: {
          expiresAt: { lt: now },
        },
      });
      
      logger.info({
        passwordTokens: passwordTokensDeleted.count,
        emailTokens: emailTokensDeleted.count,
      }, 'Expired tokens cleaned up');
      
      return {
        passwordTokens: passwordTokensDeleted.count,
        emailTokens: emailTokensDeleted.count,
      };
    } catch (error) {
      logger.error({ error }, 'Failed to cleanup expired tokens');
      return { passwordTokens: 0, emailTokens: 0 };
    }
  }
}