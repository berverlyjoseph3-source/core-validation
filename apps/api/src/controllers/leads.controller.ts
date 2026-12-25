import { Response } from 'express';
import { OrganizationRequest } from '../middleware/organization-context.middleware';
import { LeadsService } from '../services/leads.service';
import { respondWithError } from '../utils/controller-errors';
import { BulkDeleteSchema, BulkStatusSchema, CreateLeadSchema, LeadIdParamSchema, UpdateLeadStatusSchema } from '../validators/leads.validator';

// These routes are mounted behind requireOrganizationRole, so `organizationActor` is always set.
function actorOf(req: OrganizationRequest) {
  if (!req.organizationActor) throw new Error('organization context middleware is missing');
  return req.organizationActor;
}

export class LeadsController {
  static async list(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: await LeadsService.list(actorOf(req)) });
    } catch (error) {
      respondWithError(res, error, 'Failed to list leads');
    }
  }

  static async create(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const lead = await LeadsService.create(actorOf(req), CreateLeadSchema.parse(req.body));
      res.status(201).json({ success: true, data: lead });
    } catch (error) {
      respondWithError(res, error, 'Failed to create lead');
    }
  }

  static async updateStatus(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = LeadIdParamSchema.parse(req.params);
      const { status } = UpdateLeadStatusSchema.parse(req.body);
      res.json({ success: true, data: await LeadsService.updateStatus(actorOf(req), id, status) });
    } catch (error) {
      respondWithError(res, error, 'Failed to update lead status');
    }
  }

  static async bulkUpdateStatus(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { ids, status } = BulkStatusSchema.parse(req.body);
      const updated = await LeadsService.bulkUpdateStatus(actorOf(req), ids, status);
      res.json({ success: true, data: { updated } });
    } catch (error) {
      respondWithError(res, error, 'Failed to bulk update lead status');
    }
  }

  static async bulkDelete(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { ids } = BulkDeleteSchema.parse(req.body);
      const deleted = await LeadsService.bulkDelete(actorOf(req), ids);
      res.json({ success: true, data: { deleted } });
    } catch (error) {
      respondWithError(res, error, 'Failed to bulk delete leads');
    }
  }

  static async remove(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = LeadIdParamSchema.parse(req.params);
      await LeadsService.delete(actorOf(req), id);
      res.json({ success: true });
    } catch (error) {
      respondWithError(res, error, 'Failed to delete lead');
    }
  }

  static async convert(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = LeadIdParamSchema.parse(req.params);
      res.status(201).json({ success: true, data: await LeadsService.convertToContact(actorOf(req), id) });
    } catch (error) {
      respondWithError(res, error, 'Failed to convert lead');
    }
  }
}
