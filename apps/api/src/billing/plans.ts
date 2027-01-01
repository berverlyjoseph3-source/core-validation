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
  dailyValue: number; // what one remaining day is worth, in US cents
}

/**
 * The subscription after a confirmed payment. No paid time or value is ever lost: the same plan
 * is extended from where it ends; on a change of plan the unused value of the old one becomes
 * extra days of the new one.
 */
export function nextTerm(current: Term | null, plan: PlanId, interval: Interval, now: Date): Term {
  const months = interval === 'MONTH' ? 1 : 12;
  const price = PLANS[plan][interval];
  const active = current && current.periodEnd > now ? current : null;
  const unusedDays = active ? (active.periodEnd.getTime() - now.getTime()) / DAY : 0;
  const unusedValue = unusedDays * (active?.dailyValue ?? 0);

  let periodEnd: Date;
  if (active && active.plan === plan) {
    periodEnd = addMonths(active.periodEnd, months);
  } else {
    const carriedDays = unusedValue / (price / PERIOD_DAYS[interval]);
    periodEnd = new Date(addMonths(now, months).getTime() + carriedDays * DAY);
  }
  // Monthly and yearly purchases of one plan are worth different amounts per day, so they are averaged.
  const dailyValue = (unusedValue + price) / ((periodEnd.getTime() - now.getTime()) / DAY);
  return { plan, interval, periodEnd, dailyValue };
}
