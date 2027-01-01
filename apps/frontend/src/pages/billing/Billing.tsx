import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useBillingStore, type CheckoutInput, type Payment } from '../../store/billing.store';

const money = (amount: number, currency: Payment['currency']) =>
  currency === 'USD' ? `$${(amount / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : `UGX ${amount.toLocaleString('en-US')}`;
const PROVIDER_NAMES: Record<Payment['provider'], string> = { FLUTTERWAVE: 'Flutterwave', STRIPE: 'Stripe' };
const field = 'rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white';

export const Billing: React.FC = () => {
  const { overview, isLoading, isPaying, error, load, checkout, confirm } = useBillingStore();
  const [params, setParams] = useSearchParams();
  const [interval, setInterval] = useState<CheckoutInput['interval']>('MONTH');
  const [providerId, setProviderId] = useState<Payment['provider']>('FLUTTERWAVE');
  const [chosenCurrency, setCurrency] = useState<Payment['currency']>('USD');
  const [notice, setNotice] = useState<string | null>(null);
  const reference = params.get('reference');
  const checked = useRef<string | null>(null);

  const check = async (ref: string) => {
    const status = await confirm(ref);
    // The reference leaves the address only once the server has answered about it.
    if (status && params.get('reference') === ref) setParams({}, { replace: true });
    if (status === 'PAID') setNotice('Payment received. Your plan is active.');
    else if (status === 'PENDING') setNotice('This payment is not confirmed yet. If you have paid, check again in a few minutes.');
    else if (status === 'REVIEW') setNotice('The amount received does not match. Contact support; nothing has been activated.');
  };

  useEffect(() => {
    void (async () => {
      await load();
      // Back from the provider. What the address says is not believed: the server asks the provider.
      if (reference && checked.current !== reference) {
        checked.current = reference;
        await check(reference);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const provider = overview?.providers.find((p) => p.id === providerId) ?? overview?.providers[0];
  const currency = provider?.currencies.includes(chosenCurrency) ? chosenCurrency : 'USD';

  const pay = async (plan: string) => {
    if (!provider) return;
    const url = await checkout({ provider: provider.id, plan, interval, currency });
    if (url) window.location.assign(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Billing</h1>
        {overview && (
          <p className="text-secondary-400 text-sm mt-1" data-testid="current-plan">
            Current plan: {overview.plans.find((p) => p.id === overview.plan)?.name ?? 'Free'}
            {overview.periodEnd && `, paid until ${new Date(overview.periodEnd).toLocaleDateString()}`}
          </p>
        )}
      </div>

      {notice && <p role="status" className="rounded-xl border border-surface-border px-4 py-2.5 text-sm text-white">{notice}</p>}
      {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">{error}</p>}
      {isLoading && !overview && <p className="text-sm text-secondary-500">Loading…</p>}

      {overview && (
        <>
          {overview.providers.length === 0 && <p className="text-sm text-amber-300">Online payment is not set up yet.</p>}
          {!overview.canPay && <p className="text-sm text-secondary-400">Only an owner or admin of this workspace can pay.</p>}

          <div className="flex flex-wrap gap-2">
            <select aria-label="Billing period" value={interval} onChange={(e) => setInterval(e.target.value as CheckoutInput['interval'])} className={field}>
              <option value="MONTH">Monthly</option>
              <option value="YEAR">Yearly (save 20%)</option>
            </select>
            {overview.providers.length > 1 && (
              <select aria-label="Pay with" value={provider?.id} onChange={(e) => setProviderId(e.target.value as Payment['provider'])} className={field}>
                {overview.providers.map((p) => <option key={p.id} value={p.id}>{PROVIDER_NAMES[p.id]}</option>)}
              </select>
            )}
            {provider && provider.currencies.length > 1 && (
              <select aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value as Payment['currency'])} className={field}>
                {provider.currencies.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {overview.plans.map((plan) => (
              <div key={plan.id} className="rounded-2xl border border-surface-border bg-surface-card p-5">
                <p className="text-lg font-semibold text-white">{plan.name}</p>
                <p className="text-2xl font-bold text-white my-2">
                  {money(plan.prices[currency]![interval], currency)}
                  <span className="text-sm text-secondary-500"> / {interval === 'MONTH' ? 'month' : 'year'}</span>
                </p>
                <button
                  onClick={() => pay(plan.id)}
                  disabled={!overview.canPay || !provider || isPaying}
                  className="w-full rounded-xl bg-brand-gradient py-2 text-sm font-medium text-white disabled:opacity-40"
                >
                  {overview.plan === plan.id ? 'Extend' : 'Choose'} {plan.name}
                </button>
              </div>
            ))}
          </div>
          <p className="text-xs text-secondary-500">
            Each payment covers one period and does not renew by itself. If you change plan, the unused value of the current one
            becomes extra days on the new one. Card and mobile money details are entered on the payment provider’s page only.
          </p>

          {overview.payments.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-secondary-400">Payments</p>
              {overview.payments.map((p) => (
                <div key={p.reference} data-testid="payment" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-surface-border bg-surface-card p-3 text-sm text-white">
                  <span>
                    {new Date(p.createdAt).toLocaleDateString()} · {p.plan.toLowerCase()} · {money(p.amount, p.currency)} · {PROVIDER_NAMES[p.provider]}
                  </span>
                  <span className="flex items-center gap-2 text-secondary-400">
                    {{ PAID: 'Paid', PENDING: 'Not completed', REVIEW: 'Under review', FAILED: 'Did not start' }[p.status]}
                    {p.status === 'PENDING' && <button onClick={() => check(p.reference)} className="underline">Check</button>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default Billing;
