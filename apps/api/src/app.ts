import express, { Request, Response } from 'express';
import compression from 'compression';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { securityHeaders, corsConfig, requestId } from './middleware/security-headers.middleware';
import { errorHandler } from './middleware/error-handler';
import healthRoutes from './routes/health.routes';
import authRoutes from './routes/auth.routes';
import accountRoutes from './routes/account.routes';
import teamRoutes from './routes/team.routes';
import crmRoutes from './routes/crm.routes';
import leadsRoutes from './routes/leads.routes';
import messagesRoutes from './routes/messages.routes';
import appointmentsRoutes from './routes/appointments.routes';
import billingRoutes, { billingWebhooks } from './routes/billing.routes';
import reportsRoutes from './routes/reports.routes';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { requireOrganizationRole } from './middleware/organization-context.middleware';

// Builds the Express application without starting a server, so tests can
// import it directly. index.ts is the only place that calls listen().
export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(requestId());
  app.use(compression());
  app.use(securityHeaders());
  app.use(cors(corsConfig));
  app.use('/api/webhooks', billingWebhooks);
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  // Feature routes get mounted here, one at a time, as each feature is recovered.
  app.use('/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/team', teamRoutes);
  app.use('/api/user', accountRoutes);

  // Organization-owned data: every request is checked against the caller's membership in :orgId.
  const asMember = [JwtAuthGuard.protect, requireOrganizationRole('MEMBER')];
  app.use('/api/organizations/:orgId/crm', ...asMember, crmRoutes);
  app.use('/api/organizations/:orgId/leads', ...asMember, leadsRoutes);
  app.use('/api/organizations/:orgId/messages', ...asMember, messagesRoutes);
  app.use('/api/organizations/:orgId/appointments', ...asMember, appointmentsRoutes);
  app.use('/api/organizations/:orgId/billing', ...asMember, billingRoutes);
  app.use('/api/organizations/:orgId/reports', ...asMember, reportsRoutes);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ success: false, error: 'Not found', code: 'NOT_FOUND' });
  });

  app.use(errorHandler);

  return app;
}

export const app = createApp();
