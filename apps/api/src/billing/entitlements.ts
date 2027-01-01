import { Prisma } from '@prisma/client';
import { prisma } from '../db/client';
import { ConflictError } from '../services/team.errors';
import { PlanId } from './plans';

// The one place that says what a plan allows. Team seats are from the original plan definitions.
export const SEATS = { FREE: 1, STARTER: 3, PROFESSIONAL: 10, ENTERPRISE: 100 } as const;
export type EffectivePlan = keyof typeof SEATS;

const RANK: EffectivePlan[] = ['FREE', 'STARTER', 'PROFESSIONAL', 'ENTERPRISE'];
const higher = (a: EffectivePlan, b: EffectivePlan) => (RANK.indexOf(a) >= RANK.indexOf(b) ? a : b);

/** Limits only apply once the operator switches them on. */
export const limitsEnforced = () => process.env.BILLING_ENFORCE_LIMITS === 'true';

export async function organizationPlan(organizationId: string, db: Prisma.TransactionClient = prisma): Promise<EffectivePlan> {
  const subscription = await db.organizationSubscription.findUnique({ where: { organizationId } });
  return subscription && subscription.periodEnd > new Date() ? (subscription.plan as PlanId) : 'FREE';
}

/**
 * The plan used for account-wide features: what the person's own workspaces have paid for,
 * never lower than a plan already set on the account.
 */
export async function userPlan(userId: string, accountPlan: string): Promise<string> {
  const paid = await prisma.organizationSubscription.findMany({
    where: { periodEnd: { gt: new Date() }, organization: { ownerId: userId } },
    select: { plan: true },
  });
  return paid.reduce<string>(
    (best, s) => higher(best as EffectivePlan, s.plan as EffectivePlan),
    RANK.includes(accountPlan as EffectivePlan) ? accountPlan : 'FREE',
  );
}

/** Refuses a new seat beyond the plan. Never removes or locks out anyone already there. */
export async function assertSeatAvailable(
  tx: Prisma.TransactionClient,
  organizationId: string,
  options: { countInvitations: boolean; exceptEmail?: string },
): Promise<void> {
  if (!limitsEnforced()) return;
  // Additions to one workspace are checked one at a time.
  await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId}::uuid FOR NO KEY UPDATE`;
  const plan = await organizationPlan(organizationId, tx);
  const used = await tx.membership.count({
    where: {
      organizationId,
      AND: [
        {
          OR: [
            { status: 'ACTIVE' },
            ...(options.countInvitations ? [{ status: 'INVITED' as const, expiresAt: { gt: new Date() } }] : []),
          ],
        },
        // Renewing an invitation takes no new seat. Owners have no invited email (null), so say so:
        // a plain "not equal" would silently leave them out of the count.
        options.exceptEmail ? { OR: [{ invitedEmail: null }, { invitedEmail: { not: options.exceptEmail } }] } : {},
      ],
    },
  });
  if (used >= SEATS[plan]) {
    throw new ConflictError(`The ${plan.toLowerCase()} plan includes ${SEATS[plan]} team seat(s). Upgrade in Billing to add more.`);
  }
}
