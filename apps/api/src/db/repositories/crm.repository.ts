import { CrmActivity, CrmActivityType, CrmCompany, CrmContact, CrmDeal, ContactStatus, DealStage, Prisma } from '@prisma/client';
import { prisma } from '../client';
import { ConflictError, NotFoundError } from '../../services/team.errors';

// Every query here is limited to ONE organization. `organizationId` decides who may see a row;
// `userId` only records who created it. Records that refer to each other (a contact's company,
// a deal's contact) must belong to the same organization, and are checked before they are used.

const LIST_LIMIT = 500;
const AVATAR_COLORS = ['#7C3AED', '#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#EC4899', '#14B8A6'];

type Db = Prisma.TransactionClient | typeof prisma;

export interface CompanyData {
  name: string;
  domain?: string;
  industry?: string;
  size?: CrmCompany['size'];
  location?: string;
}

export interface ContactData {
  name: string;
  email: string;
  companyId?: string | null;
  phone?: string;
  title?: string;
  status?: ContactStatus;
  tags?: string[];
}

export interface DealData {
  contactId: string;
  companyId?: string;
  title: string;
  stage?: DealStage;
  valueCents?: number;
  currency?: string;
  probability?: number;
  expectedCloseDate?: Date;
  ownerName?: string;
}

async function requireCompany(db: Db, organizationId: string, companyId: string): Promise<void> {
  const company = await db.crmCompany.findFirst({ where: { id: companyId, organizationId }, select: { id: true } });
  if (!company) throw new NotFoundError('Company not found');
}

async function requireContact(db: Db, organizationId: string, contactId: string): Promise<CrmContact> {
  const contact = await db.crmContact.findFirst({ where: { id: contactId, organizationId } });
  if (!contact) throw new NotFoundError('Contact not found');
  return contact;
}

export class CrmRepository {
  // ---- Companies ----

  static async listCompanies(organizationId: string): Promise<CrmCompany[]> {
    return prisma.crmCompany.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' }, take: LIST_LIMIT });
  }

  static async createCompany(organizationId: string, createdBy: string, data: CompanyData): Promise<CrmCompany> {
    return prisma.crmCompany.create({ data: { ...data, organizationId, userId: createdBy } });
  }

  // ---- Contacts ----

  static async listContacts(organizationId: string) {
    return prisma.crmContact.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      include: { company: true },
      take: LIST_LIMIT,
    });
  }

  static async findContactById(organizationId: string, id: string) {
    return prisma.crmContact.findFirst({ where: { id, organizationId }, include: { company: true, deals: true } });
  }

  static async createContact(organizationId: string, createdBy: string, data: ContactData): Promise<CrmContact> {
    if (data.companyId) await requireCompany(prisma, organizationId, data.companyId);
    const count = await prisma.crmContact.count({ where: { organizationId } });
    return prisma.crmContact.create({
      data: {
        organizationId,
        userId: createdBy,
        companyId: data.companyId ?? null,
        name: data.name,
        email: data.email,
        phone: data.phone,
        title: data.title,
        status: data.status ?? 'LEAD',
        tags: data.tags ?? [],
        avatarColor: AVATAR_COLORS[count % AVATAR_COLORS.length],
      },
    });
  }

  static async updateContact(organizationId: string, id: string, data: Partial<ContactData>): Promise<CrmContact> {
    if (data.companyId) await requireCompany(prisma, organizationId, data.companyId);
    const updated = await prisma.crmContact.updateMany({
      where: { id, organizationId },
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone,
        title: data.title,
        status: data.status,
        tags: data.tags,
        companyId: data.companyId,
      },
    });
    if (updated.count !== 1) throw new NotFoundError('Contact not found');
    return requireContact(prisma, organizationId, id);
  }

  static async deleteContact(organizationId: string, id: string): Promise<void> {
    const deleted = await prisma.crmContact.deleteMany({ where: { id, organizationId } });
    if (deleted.count !== 1) throw new NotFoundError('Contact not found');
  }

  // ---- Deals ----

  static async listDeals(organizationId: string): Promise<CrmDeal[]> {
    return prisma.crmDeal.findMany({ where: { organizationId }, orderBy: { updatedAt: 'desc' }, take: LIST_LIMIT });
  }

  static async createDeal(organizationId: string, createdBy: string, data: DealData): Promise<CrmDeal> {
    await requireContact(prisma, organizationId, data.contactId);
    if (data.companyId) await requireCompany(prisma, organizationId, data.companyId);
    return prisma.crmDeal.create({
      data: {
        organizationId,
        userId: createdBy,
        contactId: data.contactId,
        companyId: data.companyId ?? null,
        title: data.title,
        stage: data.stage ?? 'LEAD',
        valueCents: data.valueCents ?? 0,
        currency: data.currency ?? 'USD',
        probability: data.probability ?? 0,
        expectedCloseDate: data.expectedCloseDate,
        ownerName: data.ownerName,
      },
    });
  }

  /**
   * Moves a deal and records the change on its contact's timeline, in one transaction.
   * The move only applies if the deal still has the stage we read, so two people dragging the
   * same deal at once cannot silently overwrite each other (the second one gets a 409).
   */
  static async moveDealStage(organizationId: string, dealId: string, stage: DealStage, createdBy: string): Promise<CrmDeal> {
    return prisma.$transaction(async (tx) => {
      const deal = await tx.crmDeal.findFirst({ where: { id: dealId, organizationId } });
      if (!deal) throw new NotFoundError('Deal not found');
      if (deal.stage === stage) return deal; // nothing to do, and no noise on the timeline

      const moved = await tx.crmDeal.updateMany({ where: { id: dealId, organizationId, stage: deal.stage }, data: { stage } });
      if (moved.count !== 1) throw new ConflictError('Cannot move the deal: it was changed by someone else. Reload and try again');

      await tx.crmActivity.create({
        data: {
          organizationId,
          userId: createdBy,
          contactId: deal.contactId,
          type: 'STAGE_CHANGE',
          content: `Deal "${deal.title}" moved from ${deal.stage} to ${stage}.`,
          authorName: 'System',
        },
      });
      await tx.crmContact.updateMany({ where: { id: deal.contactId, organizationId }, data: { lastActivityAt: new Date() } });
      return tx.crmDeal.findFirstOrThrow({ where: { id: dealId, organizationId } });
    });
  }

  // ---- Activities ----

  static async listActivitiesForContact(organizationId: string, contactId: string): Promise<CrmActivity[]> {
    return prisma.crmActivity.findMany({ where: { organizationId, contactId }, orderBy: { createdAt: 'desc' }, take: LIST_LIMIT });
  }

  static async addActivity(
    organizationId: string,
    createdBy: string,
    contactId: string,
    content: string,
    authorName: string,
    type: CrmActivityType = 'NOTE',
  ): Promise<CrmActivity> {
    return prisma.$transaction(async (tx) => {
      await requireContact(tx, organizationId, contactId);
      const activity = await tx.crmActivity.create({
        data: { organizationId, userId: createdBy, contactId, content, type, authorName },
      });
      await tx.crmContact.updateMany({ where: { id: contactId, organizationId }, data: { lastActivityAt: new Date() } });
      return activity;
    });
  }
}
