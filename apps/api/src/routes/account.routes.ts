import { Router } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RateLimitMiddleware } from '../auth/middleware/rate-limit.middleware';
import { AccountController } from '../controllers/account.controller';

const router = Router();
router.use(JwtAuthGuard.protect);

router.get('/security', AccountController.security);
router.put('/profile', RateLimitMiddleware.moderate(), AccountController.updateProfile);
router.post('/sign-out-others', RateLimitMiddleware.limiter({ windowMs: 15 * 60_000, maxRequests: 5 }), AccountController.signOutOthers);

export default router;
