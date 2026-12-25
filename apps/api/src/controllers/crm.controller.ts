import { Response } from 'express';
import { OrganizationRequest } from '../middleware/organization-context.middleware';
import { CrmService } from '../services/crm.service';
import { respondWithError } from '../utils/controller-errors';
import {
  AddActivitySchema,
  CreateCompanySchema,
  CreateContactSchema,
  CreateDealSchema,
  IdParamSchema,
  MoveDealSchema,
  UpdateContactSchema,
} from '../validators/crm.validator';

// These routes are mounted behind requireOrganizationRole, so `organizationActor` is always set.
function actorOf(req: OrganizationRequest) {
  if (!req.organizationActor) throw new Error('organization context middleware is missing');
  return req.organizationActor;
}

export class CrmController {
  static async getOverview(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: await CrmService.getOverview(actorOf(req)) });
    } catch (error) {
      respondWithError(res, error, 'Failed to load CRM overview');
    }
  }

  static async listCompanies(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: await CrmService.listCompanies(actorOf(req)) });
    } catch (error) {
      respondWithError(res, error, 'Failed to list CRM companies');
    }
  }

  static async createCompany(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const company = await CrmService.createCompany(actorOf(req), CreateCompanySchema.parse(req.body));
      res.status(201).json({ success: true, data: company });
    } catch (error) {
      respondWithError(res, error, 'Failed to create CRM company');
    }
  }

  static async listContacts(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: await CrmService.listContacts(actorOf(req)) });
    } catch (error) {
      respondWithError(res, error, 'Failed to list CRM contacts');
    }
  }

  static async getContact(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = IdParamSchema.parse(req.params);
      const contact = await CrmService.getContact(actorOf(req), id);
      if (!contact) {
        res.status(404).json({ success: false, error: 'Contact not found' });
        return;
      }
      res.json({ success: true, data: contact });
    } catch (error) {
      respondWithError(res, error, 'Failed to load CRM contact');
    }
  }

  static async createContact(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const contact = await CrmService.createContact(actorOf(req), CreateContactSchema.parse(req.body));
      res.status(201).json({ success: true, data: contact });
    } catch (error) {
      respondWithError(res, error, 'Failed to create CRM contact');
    }
  }

  static async updateContact(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = IdParamSchema.parse(req.params);
      const contact = await CrmService.updateContact(actorOf(req), id, UpdateContactSchema.parse(req.body));
      res.json({ success: true, data: contact });
    } catch (error) {
      respondWithError(res, error, 'Failed to update CRM contact');
    }
  }

  static async deleteContact(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = IdParamSchema.parse(req.params);
      await CrmService.deleteContact(actorOf(req), id);
      res.json({ success: true });
    } catch (error) {
      respondWithError(res, error, 'Failed to delete CRM contact');
    }
  }

  static async addActivity(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = IdParamSchema.parse(req.params);
      const { content } = AddActivitySchema.parse(req.body);
      res.status(201).json({ success: true, data: await CrmService.addNote(actorOf(req), id, content) });
    } catch (error) {
      respondWithError(res, error, 'Failed to add CRM activity');
    }
  }

  static async listDeals(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: await CrmService.listDeals(actorOf(req)) });
    } catch (error) {
      respondWithError(res, error, 'Failed to list CRM deals');
    }
  }

  static async createDeal(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const deal = await CrmService.createDeal(actorOf(req), CreateDealSchema.parse(req.body));
      res.status(201).json({ success: true, data: deal });
    } catch (error) {
      respondWithError(res, error, 'Failed to create CRM deal');
    }
  }

  static async moveDeal(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = IdParamSchema.parse(req.params);
      const { stage } = MoveDealSchema.parse(req.body);
      res.json({ success: true, data: await CrmService.moveDeal(actorOf(req), id, stage) });
    } catch (error) {
      respondWithError(res, error, 'Failed to move CRM deal');
    }
  }
}
