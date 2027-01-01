import { Prisma } from '@prisma/client';
import { prisma } from '../db/client';

const DAY = 86_400_000;

// Every query is filtered by organizationId. Only counts and sums leave this service: no names or addresses.
export class ReportsService {
  static async overview(organizationId: string, days: number, timeZone: string) {
    const now = new Date();
    const from = new Date(now.getTime() - days * DAY);
    const before = new Date(from.getTime() - days * DAY);
    const org = { organizationId };

    const period = async (gte: Date, lt: Date) => {
      const created = { ...org, createdAt: { gte, lt } };
      const [leads, converted, contacts, dealsWon, appointments, messages] = await Promise.all([
        prisma.lead.count({ where: created }),
        prisma.lead.count({ where: { ...org, status: 'CONVERTED', updatedAt: { gte, lt } } }),
        prisma.crmContact.count({ where: created }),
        prisma.crmDeal.count({ where: { ...org, stage: 'WON', updatedAt: { gte, lt } } }),
        prisma.appointment.count({ where: created }),
        prisma.conversationMessage.count({ where: created }),
      ]);
      return { leads, converted, contacts, dealsWon, appointments, messages };
    };

    // Days are the viewer's own calendar days. Stored times are UTC.
    const daily = (table: 'leads' | 'appointments' | 'conversation_messages') =>
      prisma.$queryRaw<{ day: string; total: number }[]>`
        SELECT to_char((created_at AT TIME ZONE 'UTC') AT TIME ZONE ${timeZone}, 'YYYY-MM-DD') AS day, count(*)::int AS total
          FROM ${Prisma.raw(table)}
         WHERE organization_id = ${organizationId}::uuid AND created_at >= ${from}
         GROUP BY 1`;

    const [current, previous, leadStatus, leadSource, deals, apptStatus, channels, upcoming, unread, members, l, a, m] =
      await Promise.all([
        period(from, new Date(now.getTime() + 1000)),
        period(before, from),
        prisma.lead.groupBy({ by: ['status'], where: org, _count: { _all: true } }),
        prisma.lead.groupBy({ by: ['source'], where: org, _count: { _all: true } }),
        prisma.crmDeal.groupBy({ by: ['stage', 'currency'], where: org, _count: { _all: true }, _sum: { valueCents: true } }),
        prisma.appointment.groupBy({ by: ['status'], where: org, _count: { _all: true } }),
        prisma.conversation.groupBy({ by: ['channel'], where: org, _count: { _all: true } }),
        prisma.appointment.count({ where: { ...org, startTime: { gte: now }, status: { in: ['SCHEDULED', 'CONFIRMED'] } } }),
        prisma.conversation.count({ where: { ...org, unreadCount: { gt: 0 } } }),
        prisma.membership.count({ where: { ...org, status: 'ACTIVE' } }),
        daily('leads'),
        daily('appointments'),
        daily('conversation_messages'),
      ]);

    const dayName = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    const lookup = (rows: { day: string; total: number }[]) => new Map(rows.map((r) => [r.day, r.total]));
    const [leadDays, apptDays, messageDays] = [lookup(l), lookup(a), lookup(m)];

    return {
      days,
      current,
      previous,
      snapshot: { upcomingAppointments: upcoming, unreadConversations: unread, teamMembers: members },
      leadsByStatus: leadStatus.map((r) => ({ label: r.status, count: r._count._all })),
      leadsBySource: leadSource.map((r) => ({ label: r.source, count: r._count._all })),
      appointmentsByStatus: apptStatus.map((r) => ({ label: r.status, count: r._count._all })),
      conversationsByChannel: channels.map((r) => ({ label: r.channel, count: r._count._all })),
      // Money of different currencies is never added together.
      pipeline: deals.map((r) => ({ stage: r.stage, currency: r.currency, count: r._count._all, valueCents: r._sum.valueCents ?? 0 })),
      daily: Array.from({ length: days }, (_, i) => {
        const date = dayName.format(new Date(now.getTime() - (days - 1 - i) * DAY));
        return { date, leads: leadDays.get(date) ?? 0, appointments: apptDays.get(date) ?? 0, messages: messageDays.get(date) ?? 0 };
      }),
    };
  }
}
