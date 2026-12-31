import express, { Router } from 'express';
import { RateLimitMiddleware } from '../auth/middleware/rate-limit.middleware';
import { BillingController } from '../controllers/billing.controller';

// Mounted at /api/organizations/:orgId/billing behind requireOrganizationRole('MEMBER').
const router = Router({ mergeParams: true });
const limit = (maxRequests: number) => RateLimitMiddleware.limiter({ windowMs: 60_000, maxRequests });

router.get('/', BillingController.overview);
router.post('/checkout', limit(10), BillingController.checkout);
router.post('/payments/:reference/confirm', limit(30), BillingController.confirm);

export default router;

// Mounted before the JSON parser: signatures are checked against the exact bytes received.
export const billingWebhooks = Router();
const raw = express.raw({ type: () => true, limit: '200kb' });
billingWebhooks.post('/flutterwave', raw, BillingController.webhook('FLUTTERWAVE'));
billingWebhooks.post('/stripe', raw, BillingController.webhook('STRIPE'));
