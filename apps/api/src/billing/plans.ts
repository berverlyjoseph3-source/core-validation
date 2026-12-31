// The only source of prices. Nothing a browser sends can change what is charged.
export const PLANS = {
  STARTER: { name: 'Starter', MONTH: 3900, YEAR: 37440 },
  PROFESSIONAL: { name: 'Professional', MONTH: 12900, YEAR: 123840 },
  ENTERPRISE: { name: 'Enterprise', MONTH: 59900, YEAR: 575040 },
} as const; // US cents

export type PlanId = keyof typeof PLANS;
export type Interval = 'MONTH' | 'YEAR';
export type Currency = 'USD' | 'UGX';

const DAY = 86_400_000;
const PERIOD_DAYS: Record<Interval, number> = { MONTH: 30.4375, YEAR: 365.25 };

/** Shillings per US dollar, if UGX pricing has been switched on. */
export function ugxRate(): number | null {
  const rate = Number(process.env.BILLING_UGX_PER_USD);
  return Number.isFinite(rate) && rate >= 1000 && rate <= 20000 ? rate : null;
}

export function priceOf(plan: PlanId, interval: Interval, currency: Currency): number | null {
  const cents = PLANS[plan][interval];
  if (currency === 'USD') return cents;
  const rate = ugxRate();
  return rate ? Math.round((cents / 100) * rate / 100) * 100 : null;
}

function addMonths(from: Date, months: number): Date {
  const result = new Date(from);
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(from.getUTCDate(), lastDay));
  return result;
}

export interface Term {
  plan: PlanId;
  interval: Interval;
  periodEnd: Date;
}

/**
 * The subscription after a confirmed payment. No paid time is ever lost:
 * the same plan is extended from where it ends, and on a change of plan the unused
 * value of the old one is turned into extra days of the new one.
 */
export function nextTerm(current: Term | null, plan: PlanId, interval: Interval, now: Date): Term {
  const months = interval === 'MONTH' ? 1 : 12;
  const active = current && current.periodEnd > now ? current : null;
  if (active && active.plan === plan) return { plan, interval, periodEnd: addMonths(active.periodEnd, months) };

  let carried = 0;
  if (active) {
    const unusedDays = (active.periodEnd.getTime() - now.getTime()) / DAY;
    const unusedValue = unusedDays * (PLANS[active.plan][active.interval] / PERIOD_DAYS[active.interval]);
    carried = unusedValue / (PLANS[plan][interval] / PERIOD_DAYS[interval]);
  }
  return { plan, interval, periodEnd: new Date(addMonths(now, months).getTime() + carried * DAY) };
}
