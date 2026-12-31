
export type AppointmentStatus = 'scheduled' | 'confirmed' | 'cancelled' | 'completed';

export interface Appointment {
  id: string;
  title: string;
  description?: string;
  contactId?: string;
  contactName?: string;
  contactEmail?: string;
  location?: string;
  status: AppointmentStatus;
  startTime: Date;
  endTime: Date;
  createdAt: Date;
}
