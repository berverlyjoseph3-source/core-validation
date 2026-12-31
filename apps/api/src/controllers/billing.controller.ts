import { Request, Response } from 'express';
import { z } from 'zod';
import { PROVIDERS, ProviderError, ProviderId } from '../billing/providers';
import { OrganizationRequest } from '../middleware/organization-context.middleware';
import { BillingService } from '../services/billing.service';
import { respondWithError } from '../utils/controller-errors';
import { logger } from '../utils/logger';

const CheckoutSchema = z
  .object({
    provider: z.enum(['FLUTTERWAVE', 'STRIPE']),
    plan: z.enum(['STARTER', 'PROFESSIONAL', 'ENTERPRISE']),
    interval: z.enum(['MONTH', 'YEAR']),
    currency: z.enum(['USD', 'UGX']),
  })
  .strict(); // an "amount" in the request is an error, not something to ignore

const ReferenceSchema = z.object({ reference: z.string().regex(/^upc_[0-9a-f]{40}$/) });

function actorOf(req: OrganizationRequest) {
  if (!req.organizationActor) throw new Error('organization context middleware is missing');
  return req.organizationActor;
}

function fail(res: Response, error: unknown, context: string) {
  if (error instanceof ProviderError) {
    logger.warn({ reason: error.message }, context);
    res.status(502).json({ success: false, error: 'The payment provider is not responding. Nothing was changed; try again shortly.' });
    return;
  }
  respondWithError(res, error, context);
}

export class BillingController {
  static async overview(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: await BillingService.overview(actorOf(req)) });
    } catch (error) {
      fail(res, error, 'Failed to load billing');
    }
  }

  static async checkout(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const actor = actorOf(req);
      // Spending is for owners and admins; everyone in the workspace may see the plan.
      if (actor.role !== 'OWNER' && actor.role !== 'ADMIN') {
        res.status(403).json({ success: false, error: 'Only an owner or admin can pay for this workspace' });
        return;
      }
      const input = CheckoutSchema.parse(req.body) as Required<z.infer<typeof CheckoutSchema>>;
      res.status(201).json({ success: true, data: await BillingService.checkout(actor, req.user!.email, input) });
    } catch (error) {
      fail(res, error, 'Failed to start checkout');
    }
  }

  static async confirm(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { reference } = ReferenceSchema.parse(req.params);
      res.json({ success: true, data: await BillingService.confirm(actorOf(req), reference) });
    } catch (error) {
      fail(res, error, 'Failed to confirm payment');
    }
  }

  /** Public: the signature is the only proof of the sender, and the body is never trusted for money. */
  static webhook(providerId: ProviderId) {
    return async (req: Request, res: Response): Promise<void> => {
      const provider = PROVIDERS[providerId];
      if (!provider.enabled()) {
        res.status(404).json({ success: false, error: 'Not found' });
        return;
      }
      let event: { valid: boolean; reference: string | null };
      try {
        event = provider.readWebhook(Buffer.isBuffer(req.body) ? req.body : Buffer.from(''), req.headers);
      } catch {
        res.status(400).json({ success: false, error: 'Unreadable request' });
        return;
      }
      if (!event.valid) {
        res.status(401).json({ success: false, error: 'Invalid signature' });
        return;
      }
      try {
        if (event.reference) await BillingService.confirmByReference(providerId, event.reference);
        res.json({ success: true });
      } catch (error) {
        logger.error({ error: (error as Error).message }, 'Payment callback could not be processed');
        res.status(503).json({ success: false, error: 'Try again later' }); // the provider retries
      }
    };
  }
}
