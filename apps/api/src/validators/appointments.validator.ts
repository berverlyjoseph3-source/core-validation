import { z } from 'zod';

const when = z.string().datetime({ offset: true }).transform((v) => new Date(v));
const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || undefined).optional();

const fields = {
  title: z.string().trim().min(1).max(255),
  description: optionalText(5000),
  contactName: optionalText(255),
  contactEmail: z.union([z.literal('').transform(() => undefined), z.string().trim().toLowerCase().email().max(255)]).optional(),
  location: optionalText(255),
  startTime: when,
  endTime: when,
};

export const CreateAppointmentSchema = z
  .object({ ...fields, contactId: z.string().uuid().optional() })
  .refine((v) => v.endTime > v.startTime, { message: 'The end must be after the start', path: ['endTime'] });
export type CreateAppointmentInput = z.infer<typeof CreateAppointmentSchema>;

export const UpdateAppointmentSchema = z
  .object({ ...fields, status: z.enum(['SCHEDULED', 'CONFIRMED', 'CANCELLED', 'COMPLETED']) })
  .partial()
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });
export type UpdateAppointmentInput = z.infer<typeof UpdateAppointmentSchema>;

export const AppointmentIdParamSchema = z.object({ id: z.string().uuid() });
export const AppointmentRangeSchema = z
  .object({ from: when.optional(), to: when.optional() })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: '"from" must not be after "to"', path: ['from'] });
