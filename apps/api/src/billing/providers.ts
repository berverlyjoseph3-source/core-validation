import crypto from 'crypto';
import { Currency } from './plans';

export type ProviderId = 'FLUTTERWAVE' | 'STRIPE';

export interface CheckoutRequest {
  reference: string;
  amount: number; // smallest unit
  currency: Currency;
  email: string;
  description: string;
  returnUrl: string;
}

/** What the provider itself says about a payment. */
export interface Settlement {
  paid: boolean;
  reference: string;
  transactionId: string;
  amount: number; // smallest unit
  currency: string;
}

export class ProviderError extends Error {}

const production = () => process.env.NODE_ENV === 'production';
// The address can be replaced only outside production, so that tests can stand in for the provider.
const baseUrl = (override: string | undefined, real: string) => (!production() && override ? override : real);
// USD travels in cents here; Flutterwave counts in whole units.
const factor = (currency: string) => (currency === 'USD' ? 100 : 1);

async function call(url: string, init: RequestInit): Promise<any> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new ProviderError('The payment provider could not be reached');
  }
  if (response.status === 404 || response.status === 400) return null; // e.g. no transaction yet
  if (!response.ok) throw new ProviderError(`The payment provider answered ${response.status}`);
  return response.json();
}

function sameSecret(a: string, b: string): boolean {
  const hash = (v: string) => crypto.createHash('sha256').update(v).digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
}

const flutterwave = {
  id: 'FLUTTERWAVE' as const,
  // Both secrets or nothing: without the webhook hash, callbacks could not be checked.
  enabled: () => Boolean(process.env.FLUTTERWAVE_SECRET_KEY && process.env.FLUTTERWAVE_WEBHOOK_HASH),
  url: () => baseUrl(process.env.FLUTTERWAVE_API_URL, 'https://api.flutterwave.com/v3'),
  headers: () => ({ Authorization: `Bearer ${process.env.FLUTTERWAVE_SECRET_KEY}`, 'Content-Type': 'application/json' }),

  async createCheckout(input: CheckoutRequest) {
    const body = await call(`${this.url()}/payments`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        tx_ref: input.reference,
        amount: input.amount / factor(input.currency),
        currency: input.currency,
        redirect_url: input.returnUrl,
        customer: { email: input.email },
        customizations: { title: 'Upcaters', description: input.description },
      }),
    });
    const link = body?.data?.link;
    if (body?.status !== 'success' || typeof link !== 'string') throw new ProviderError('Checkout was not created');
    return { url: link, checkoutId: null as string | null };
  },

  async lookup(payment: { reference: string }): Promise<Settlement | null> {
    const body = await call(`${this.url()}/transactions/verify_by_reference?tx_ref=${encodeURIComponent(payment.reference)}`, {
      headers: this.headers(),
    });
    const data = body?.data;
    if (body?.status !== 'success' || !data) return null;
    return {
      paid: data.status === 'successful',
      reference: String(data.tx_ref),
      transactionId: String(data.id),
      amount: Math.round(Number(data.amount) * factor(String(data.currency))),
      currency: String(data.currency),
    };
  },

  /** Returns the payment reference of a genuine callback, null for one that is not about a payment. */
  readWebhook(rawBody: Buffer, headers: Record<string, unknown>): { valid: boolean; reference: string | null } {
    const given = headers['verif-hash'];
    if (typeof given !== 'string' || !sameSecret(given, process.env.FLUTTERWAVE_WEBHOOK_HASH as string)) {
      return { valid: false, reference: null };
    }
    const body = JSON.parse(rawBody.toString('utf8'));
    const reference = body?.data?.tx_ref ?? body?.txRef;
    return { valid: true, reference: typeof reference === 'string' ? reference : null };
  },
};

const stripe = {
  id: 'STRIPE' as const,
  enabled: () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET),
  url: () => baseUrl(process.env.STRIPE_API_URL, 'https://api.stripe.com/v1'),
  headers: () => ({ Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' }),

  async createCheckout(input: CheckoutRequest) {
    const body = await call(`${this.url()}/checkout/sessions`, {
      method: 'POST',
      headers: this.headers(),
      body: new URLSearchParams({
        mode: 'payment',
        client_reference_id: input.reference,
        customer_email: input.email,
        success_url: input.returnUrl,
        cancel_url: input.returnUrl,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': input.currency.toLowerCase(),
        'line_items[0][price_data][unit_amount]': String(input.amount),
        'line_items[0][price_data][product_data][name]': input.description,
      }).toString(),
    });
    if (typeof body?.url !== 'string' || typeof body?.id !== 'string') throw new ProviderError('Checkout was not created');
    return { url: body.url as string, checkoutId: body.id as string | null };
  },

  async lookup(payment: { providerCheckoutId?: string | null }): Promise<Settlement | null> {
    if (!payment.providerCheckoutId) return null;
    const data = await call(`${this.url()}/checkout/sessions/${encodeURIComponent(payment.providerCheckoutId)}`, {
      headers: this.headers(),
    });
    if (!data) return null;
    return {
      paid: data.payment_status === 'paid',
      reference: String(data.client_reference_id),
      transactionId: String(data.payment_intent ?? data.id),
      amount: Number(data.amount_total),
      currency: String(data.currency).toUpperCase(),
    };
  },

  readWebhook(rawBody: Buffer, headers: Record<string, unknown>): { valid: boolean; reference: string | null } {
    const header = String(headers['stripe-signature'] ?? '');
    const parts = header.split(',').map((p) => p.split('='));
    const timestamp = Number(parts.find(([k]) => k === 't')?.[1]);
    // Old signatures are refused, so a captured callback cannot be replayed later.
    if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300) return { valid: false, reference: null };
    const expected = crypto
      .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET as string)
      .update(`${timestamp}.`)
      .update(rawBody)
      .digest('hex');
    if (!parts.some(([k, v]) => k === 'v1' && sameSecret(v ?? '', expected))) return { valid: false, reference: null };
    const reference = JSON.parse(rawBody.toString('utf8'))?.data?.object?.client_reference_id;
    return { valid: true, reference: typeof reference === 'string' ? reference : null };
  },
};

export const PROVIDERS = { FLUTTERWAVE: flutterwave, STRIPE: stripe };
