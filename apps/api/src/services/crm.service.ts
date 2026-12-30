import { DealStage } from '@prisma/client';
import { CrmRepository } from '../db/repositories/crm.repository';
import { UserRepository } from '../db/repositories/user.repository';
import type { OrganizationActor } from './team.service';
import type { CreateCompanyInput, CreateContactInput, CreateDealInput, UpdateContactInput } from '../validators/crm.validator';

// Every method takes the caller's verified membership (`actor`), so it can only ever act on the
// organization the caller belongs to. See requireOrganizationRole.
export class CrmService {
  static async getOverview(actor: OrganizationActor) {
    const [contacts, deals, companies] = await Promise.all([
      CrmRepository.listContacts(actor.organizationId),
      CrmRepository.listDeals(actor.organizationId),
      CrmRepository.listCompanies(actor.organizationId),
    ]);
    return { contacts, deals, companies };
  }

  static listCompanies(actor: OrganizationActor) {
    return CrmRepository.listCompanies(actor.organizationId);
  }

  static createCompany(actor: OrganizationActor, input: CreateCompanyInput) {
    return CrmRepository.createCompany(actor.organizationId, actor.userId, input);
  }

  static listContacts(actor: OrganizationActor) {
    return CrmRepository.listContacts(actor.organizationId);
  }

  static async getContact(actor: OrganizationActor, id: string) {
    const contact = await CrmRepository.findContactById(actor.organizationId, id);
    if (!contact) return null;
    const activities = await CrmRepository.listActivitiesForContact(actor.organizationId, id);
    return { ...contact, activities };
  }

  static createContact(actor: OrganizationActor, input: CreateContactInput) {
    return CrmRepository.createContact(actor.organizationId, actor.userId, input);
  }

  static updateContact(actor: OrganizationActor, id: string, input: UpdateContactInput) {
    return CrmRepository.updateContact(actor.organizationId, id, input);
  }

  static deleteContact(actor: OrganizationActor, id: string) {
    return CrmRepository.deleteContact(actor.organizationId, id);
  }

  static listDeals(actor: OrganizationActor) {
    return CrmRepository.listDeals(actor.organizationId);
  }

  static createDeal(actor: OrganizationActor, input: CreateDealInput) {
    const { expectedCloseDate, ...rest } = input;
    return CrmRepository.createDeal(actor.organizationId, actor.userId, {
      ...rest,
      expectedCloseDate: expectedCloseDate ? new Date(expectedCloseDate) : undefined,
    });
  }

  static moveDeal(actor: OrganizationActor, dealId: string, stage: DealStage) {
    return CrmRepository.moveDealStage(actor.organizationId, dealId, stage, actor.userId);
  }

  static async addNote(actor: OrganizationActor, contactId: string, content: string) {
    // Notes are signed with the real author, since several people now share one organization.
    const author = await UserRepository.findById(actor.userId);
    return CrmRepository.addActivity(actor.organizationId, actor.userId, contactId, content, author?.name || author?.email || 'Unknown');
  }
}
