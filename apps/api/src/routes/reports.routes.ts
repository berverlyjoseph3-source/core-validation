import { Response, Router } from 'express';
import { z } from 'zod';
import { RateLimitMiddleware } from '../auth/middleware/rate-limit.middleware';
import { OrganizationRequest } from '../middleware/organization-context.middleware';
import { ReportsService } from '../services/reports.service';
import { respondWithError } from '../utils/controller-errors';

const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(value);
  } catch {
    return false;
  }
};

const QuerySchema = z.object({
  days: z.enum(['7', '30', '90']).default('30').transform(Number),
  timeZone: z.string().max(64).refine(isTimeZone, 'Unknown time zone').default('UTC'),
});

// Mounted at /api/organizations/:orgId/reports behind requireOrganizationRole('MEMBER').
const router = Router({ mergeParams: true });

router.get('/', RateLimitMiddleware.limiter({ windowMs: 60_000, maxRequests: 60 }), async (req: OrganizationRequest, res: Response) => {
  try {
    const { days, timeZone } = QuerySchema.parse(req.query);
    const data = await ReportsService.overview(req.organizationActor!.organizationId, days, timeZone);
    res.json({ success: true, data });
  } catch (error) {
    respondWithError(res, error, 'Failed to build the report');
  }
});

export default router;
