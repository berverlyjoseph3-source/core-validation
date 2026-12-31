import { AppointmentsRepository } from '../db/repositories/appointments.repository';
import { CreateAppointmentInput, UpdateAppointmentInput } from '../validators/appointments.validator';
import { ConflictError, NotFoundError } from './team.errors';
import { OrganizationActor } from './team.service';

export class AppointmentsService {
  static list(actor: OrganizationActor, from?: Date, to?: Date) {
    return AppointmentsRepository.list(actor.organizationId, from, to);
  }

  static async create(actor: OrganizationActor, input: CreateAppointmentInput) {
    if (input.contactId && !(await AppointmentsRepository.contactExists(actor.organizationId, input.contactId))) {
      throw new NotFoundError('Contact not found');
    }
    return AppointmentsRepository.create(actor.organizationId, actor.userId, input);
  }

  static async update(actor: OrganizationActor, id: string, input: UpdateAppointmentInput) {
    const existing = await this.require(actor, id);
    // A change of only one end must still agree with the stored other end.
    if ((input.endTime ?? existing.endTime) <= (input.startTime ?? existing.startTime)) {
      throw new ConflictError('The end must be after the start');
    }
    if (!(await AppointmentsRepository.update(actor.organizationId, id, input))) {
      throw new NotFoundError('Appointment not found');
    }
    return this.require(actor, id);
  }

  static async delete(actor: OrganizationActor, id: string) {
    if (!(await AppointmentsRepository.delete(actor.organizationId, id))) throw new NotFoundError('Appointment not found');
  }

  private static async require(actor: OrganizationActor, id: string) {
    const appointment = await AppointmentsRepository.find(actor.organizationId, id);
    if (!appointment) throw new NotFoundError('Appointment not found');
    return appointment;
  }
}
