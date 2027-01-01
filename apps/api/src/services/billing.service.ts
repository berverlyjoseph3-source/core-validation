import crypto from 'crypto';
import { BillingPayment } from '@prisma/client';
import { prisma } from '../db/client';
import { Currency, Interval, PlanId, PLANS, nextTerm, priceOf, ugxRate } from '../billing/plans';
import { PROVIDERS, ProviderId } from '../billing/providers';
import { logger } from '../utils/logger';
import { ConflictError, NotFoundError } from './team.errors';
import { OrganizationActor } from './team.service';

const publicPayment = (p: BillingPayment) => ({
  reference: p.reference,
  provider: p.provider,
  plan: p.plan,
  interval: p.billingInterval,
  amount: p.amount,
  currency: p.currency,
  status: p.status,
  createdAt: p.createdAt,
  paidAt: p.paidAt,
});

export class BillingService {
  static async overview(actor: OrganizationActor) {
    const organizationId = actor.organizationId;
    const [subscription, payments] = await Promise.all([
      prisma.organizationSubscription.findUnique({ where: { organizationId } }),
      prisma.billingPayment.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);
    const active = subscription && subscription.periodEnd > new Date();
    const currencies: Currency[] = ugxRate() ? ['USD', 'UGX'] : ['USD'];
    return {
      plan: active ? subscription.plan : 'FREE',
      interval: active ? subscription.billingInterval : null,
      periodEnd: active ? subscription.periodEnd : null,
      canPay: actor.role === 'OWNER' || actor.role === 'ADMIN',
      providers: (Object.keys(PROVIDERS) as ProviderId[])
        .filter((id) => PROVIDERS[id].enabled())
        // Stripe is offered in US dollars only.
        .map((id) => ({ id, currencies: id === 'STRIPE' ? (['USD'] as Currency[]) : currencies })),
      plans: (Object.keys(PLANS) as PlanId[]).map((id) => ({
        id,
        name: PLANS[id].name,
        prices: Object.fromEntries(
          currencies.map((c) => [c, { MONTH: priceOf(id, 'MONTH', c), YEAR: priceOf(id, 'YEAR', c) }]),
        ),
      })),
      payments: payments.map(publicPayment),
    };
  }

  static async checkout(
    actor: OrganizationActor,
    email: string,
    input: { provider: ProviderId; plan: PlanId; interval: Interval; currency: Currency },
  ) {
    const provider = PROVIDERS[input.provider];
    const amount = priceOf(input.plan, input.interval, input.currency);
    if (!provider.enabled() || amount === null || (input.provider === 'STRIPE' && input.currency !== 'USD')) {
      throw new ConflictError('That way of paying is not available');
    }
    const reference = `upc_${crypto.randomBytes(20).toString('hex')}`;
    const payment = await prisma.billingPayment.create({
      data: {
        organizationId: actor.organizationId,
        createdBy: actor.userId,
        provider: input.provider,
        reference,
        plan: input.plan,
        billingInterval: input.interval,
        amount,
        currency: input.currency,
      },
    });
    const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
    let session: { url: string; checkoutId: string | null };
    try {
      session = await provider.createCheckout({
        reference,
        amount,
        currency: input.currency,
        email,
        description: `${PLANS[input.plan].name} plan, one ${input.interval.toLowerCase()}`,
        returnUrl: `${appUrl}/billing?reference=${reference}`,
      });
    } catch (error) {
      // Not left looking like a payment in progress. A late confirmed payment can still settle it.
      await prisma.billingPayment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status: 'FAILED' } });
      throw error;
    }
    if (session.checkoutId) {
      await prisma.billingPayment.update({ where: { id: payment.id }, data: { providerCheckoutId: session.checkoutId } });
    }
    return { reference, url: session.url };
  }

  /** Asked by the person returning from checkout; only for payments of their own organization. */
  static async confirm(actor: OrganizationActor, reference: string) {
    const payment = await prisma.billingPayment.findFirst({ where: { reference, organizationId: actor.organizationId } });
    if (!payment) throw new NotFoundError('Payment not found');
    return publicPayment(await this.settle(payment));
  }

  /** Asked by a provider's callback. An unknown reference is ignored. */
  static async confirmByReference(provider: ProviderId, reference: string) {
    const payment = await prisma.billingPayment.findFirst({ where: { reference, provider } });
    if (payment) await this.settle(payment);
  }

  // The one place a payment can become PAID, and only on the provider's own answer.
  private static async settle(payment: BillingPayment): Promise<BillingPayment> {
    if (payment.status === 'PAID') return payment;
    const result = await PROVIDERS[payment.provider as ProviderId].lookup(payment);
    if (!result || !result.paid || result.reference !== payment.reference) return payment;

    if (result.currency !== payment.currency || result.amount !== payment.amount) {
      logger.warn({ reference: payment.reference }, 'Payment does not match what was asked; held for review');
      await prisma.billingPayment.updateMany({ where: { id: payment.id, status: { in: ['PENDING', 'FAILED'] } }, data: { status: 'REVIEW' } });
    } else {
      await prisma.$transaction(async (tx) => {
        const now = new Date();
        // Only one caller can win this, however many callbacks and page loads arrive together.
        const won = await tx.billingPayment.updateMany({
          where: { id: payment.id, status: { not: 'PAID' } },
          data: { status: 'PAID', paidAt: now, providerTransactionId: result.transactionId },
        });
        if (won.count !== 1) return;
        const organizationId = payment.organizationId;
        // Two payments of one organization are applied one after the other.
        await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId}::uuid FOR NO KEY UPDATE`;
        const current = await tx.organizationSubscription.findUnique({ where: { organizationId } });
        const term = nextTerm(
          current && {
            plan: current.plan as PlanId,
            interval: current.billingInterval as Interval,
            periodEnd: current.periodEnd,
            dailyValue: current.dailyValue,
          },
          payment.plan as PlanId,
          payment.billingInterval as Interval,
          now,
        );
        const data = {
          plan: term.plan,
          billingInterval: term.interval,
          periodEnd: term.periodEnd,
          dailyValue: term.dailyValue,
        };
        await tx.organizationSubscription.upsert({ where: { organizationId }, create: { organizationId, ...data }, update: data });
      });
    }
    return (await prisma.billingPayment.findUnique({ where: { id: payment.id } })) as BillingPayment;
  }
}
