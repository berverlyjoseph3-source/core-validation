import { AgentType, CrmContact, Lead, LeadSource, LeadStatus } from '@prisma/client';
import { prisma } from '../client';
import { ConflictError, NotFoundError } from '../../services/team.errors';

const LIST_LIMIT = 500;

export interface LeadData {
  name: string;
  email: string;
  company?: string;
  source?: LeadSource;
  status?: LeadStatus;
  score?: number;
  conversionProbability?: number;
  assignedAgent?: AgentType;
  estimatedValueCents?: number;
}

// Leads belong to an organization (`organizationId`); `userId` only records who added them.
// A lead that has been converted is final: it is never edited or re-converted.
export class LeadsRepository {
  static async list(organizationId: string): Promise<Lead[]> {
    return prisma.lead.findMany({ where: { organizationId }, orderBy: { score: 'desc' }, take: LIST_LIMIT });
  }

  static async create(organizationId: string, createdBy: string, data: LeadData): Promise<Lead> {
    return prisma.lead.create({
      data: {
        organizationId,
        userId: createdBy,
        name: data.name,
        email: data.email,
        company: data.company,
        source: data.source ?? 'WEBSITE',
        status: data.status ?? 'NEW',
        score: data.score ?? 0,
        conversionProbability: data.conversionProbability ?? 0,
        assignedAgent: data.assignedAgent,
        estimatedValueCents: data.estimatedValueCents,
      },
    });
  }

  static async updateStatus(organizationId: string, id: string, status: LeadStatus): Promise<Lead> {
    const updated = await prisma.lead.updateMany({
      where: { id, organizationId, status: { not: 'CONVERTED' } },
      data: { status, lastActivityAt: new Date() },
    });
    if (updated.count !== 1) await LeadsRepository.explainMiss(organizationId, id);
    return prisma.lead.findFirstOrThrow({ where: { id, organizationId } });
  }

  /** Only changes leads of this organization that are not converted yet; returns how many changed. */
  static async bulkUpdateStatus(organizationId: string, ids: string[], status: LeadStatus): Promise<number> {
    const result = await prisma.lead.updateMany({
      where: { id: { in: ids }, organizationId, status: { not: 'CONVERTED' } },
      data: { status, lastActivityAt: new Date() },
    });
    return result.count;
  }

  static async bulkDelete(organizationId: string, ids: string[]): Promise<number> {
    const result = await prisma.lead.deleteMany({ where: { id: { in: ids }, organizationId } });
    return result.count;
  }

  static async delete(organizationId: string, id: string): Promise<void> {
    const deleted = await prisma.lead.deleteMany({ where: { id, organizationId } });
    if (deleted.count !== 1) throw new NotFoundError('Lead not found');
  }

  /**
   * Turns a lead into a CRM contact (linked to a company of the same name, created if needed).
   *
   * Claiming the lead is a conditional update (`status != CONVERTED`) inside the same transaction
   * as the contact creation, so if two requests convert the same lead at once exactly one wins, the
   * other gets a 409, and a failure while creating the contact undoes the claim.
   */
  static async convertToContact(organizationId: string, createdBy: string, id: string): Promise<CrmContact> {
    return prisma.$transaction(async (tx) => {
      const claimed = await tx.lead.updateMany({
        where: { id, organizationId, status: { not: 'CONVERTED' } },
        data: { status: 'CONVERTED', lastActivityAt: new Date() },
      });
      if (claimed.count !== 1) {
        const exists = await tx.lead.findFirst({ where: { id, organizationId }, select: { id: true } });
        if (!exists) throw new NotFoundError('Lead not found');
        throw new ConflictError('Cannot convert: this lead has already been converted');
      }

      const lead = await tx.lead.findFirstOrThrow({ where: { id, organizationId } });

      let companyId: string | null = null;
      if (lead.company) {
        const existing = await tx.crmCompany.findFirst({
          where: { organizationId, name: { equals: lead.company, mode: 'insensitive' } },
          select: { id: true },
        });
        companyId = existing
          ? existing.id
          : (await tx.crmCompany.create({ data: { organizationId, userId: createdBy, name: lead.company } })).id;
      }

      return tx.crmContact.create({
        data: {
          organizationId,
          userId: createdBy,
          companyId,
          name: lead.name,
          email: lead.email,
          status: 'CUSTOMER',
          tags: ['converted-lead'],
        },
      });
    });
  }

  private static async explainMiss(organizationId: string, id: string): Promise<never> {
    const lead = await prisma.lead.findFirst({ where: { id, organizationId }, select: { status: true } });
    if (!lead) throw new NotFoundError('Lead not found');
    throw new ConflictError('Cannot change a converted lead');
  }
}
