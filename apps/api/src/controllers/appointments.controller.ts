import { Response } from 'express';
import { OrganizationRequest } from '../middleware/organization-context.middleware';
import { AppointmentsService } from '../services/appointments.service';
import { respondWithError } from '../utils/controller-errors';
import {
  AppointmentIdParamSchema,
  AppointmentRangeSchema,
  CreateAppointmentSchema,
  UpdateAppointmentSchema,
} from '../validators/appointments.validator';

// These routes are mounted behind requireOrganizationRole, so `organizationActor` is always set.
function actorOf(req: OrganizationRequest) {
  if (!req.organizationActor) throw new Error('organization context middleware is missing');
  return req.organizationActor;
}

export class AppointmentsController {
  static async list(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { from, to } = AppointmentRangeSchema.parse(req.query);
      res.json({ success: true, data: await AppointmentsService.list(actorOf(req), from, to) });
    } catch (error) {
      respondWithError(res, error, 'Failed to list appointments');
    }
  }

  static async create(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const input = CreateAppointmentSchema.parse(req.body);
      res.status(201).json({ success: true, data: await AppointmentsService.create(actorOf(req), input) });
    } catch (error) {
      respondWithError(res, error, 'Failed to create appointment');
    }
  }

  static async update(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = AppointmentIdParamSchema.parse(req.params);
      const input = UpdateAppointmentSchema.parse(req.body);
      res.json({ success: true, data: await AppointmentsService.update(actorOf(req), id, input) });
    } catch (error) {
      respondWithError(res, error, 'Failed to update appointment');
    }
  }

  static async remove(req: OrganizationRequest, res: Response): Promise<void> {
    try {
      const { id } = AppointmentIdParamSchema.parse(req.params);
      await AppointmentsService.delete(actorOf(req), id);
      res.json({ success: true });
    } catch (error) {
      respondWithError(res, error, 'Failed to delete appointment');
    }
  }
}
