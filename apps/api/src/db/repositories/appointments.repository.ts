import { Appointment } from '@prisma/client';
import { prisma } from '../client';
import { CreateAppointmentInput, UpdateAppointmentInput } from '../../validators/appointments.validator';

// Every query is filtered by organizationId: that, not the creator, decides who may see a row.
export class AppointmentsRepository {
  /** The latest 500 by start time, returned earliest first. */
  static async list(organizationId: string, from?: Date, to?: Date): Promise<Appointment[]> {
    const rows = await prisma.appointment.findMany({
      where: { organizationId, startTime: { gte: from, lte: to } },
      orderBy: { startTime: 'desc' },
      take: 500,
    });
    return rows.reverse();
  }

  static find(organizationId: string, id: string): Promise<Appointment | null> {
    return prisma.appointment.findFirst({ where: { id, organizationId } });
  }

  static async contactExists(organizationId: string, id: string): Promise<boolean> {
    return (await prisma.crmContact.count({ where: { id, organizationId } })) === 1;
  }

  static create(organizationId: string, userId: string, data: CreateAppointmentInput): Promise<Appointment> {
    return prisma.appointment.create({
      data: {
        organizationId,
        userId,
        contactId: data.contactId,
        title: data.title,
        description: data.description,
        contactName: data.contactName,
        contactEmail: data.contactEmail,
        location: data.location,
        startTime: data.startTime,
        endTime: data.endTime,
      },
    });
  }

  static async update(organizationId: string, id: string, data: UpdateAppointmentInput): Promise<boolean> {
    return (await prisma.appointment.updateMany({ where: { id, organizationId }, data })).count === 1;
  }

  static async delete(organizationId: string, id: string): Promise<boolean> {
    return (await prisma.appointment.deleteMany({ where: { id, organizationId } })).count === 1;
  }
}
