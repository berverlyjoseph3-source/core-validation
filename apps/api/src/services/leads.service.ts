import { LeadStatus } from '@prisma/client';
import { LeadsRepository } from '../db/repositories/leads.repository';
import type { OrganizationActor } from './team.service';
import type { CreateLeadInput } from '../validators/leads.validator';

export class LeadsService {
  static list(actor: OrganizationActor) {
    return LeadsRepository.list(actor.organizationId);
  }

  static create(actor: OrganizationActor, input: CreateLeadInput) {
    return LeadsRepository.create(actor.organizationId, actor.userId, input);
  }

  static updateStatus(actor: OrganizationActor, id: string, status: LeadStatus) {
    return LeadsRepository.updateStatus(actor.organizationId, id, status);
  }

  static bulkUpdateStatus(actor: OrganizationActor, ids: string[], status: LeadStatus) {
    return LeadsRepository.bulkUpdateStatus(actor.organizationId, ids, status);
  }

  static bulkDelete(actor: OrganizationActor, ids: string[]) {
    return LeadsRepository.bulkDelete(actor.organizationId, ids);
  }

  static delete(actor: OrganizationActor, id: string) {
    return LeadsRepository.delete(actor.organizationId, id);
  }

  static convertToContact(actor: OrganizationActor, id: string) {
    return LeadsRepository.convertToContact(actor.organizationId, actor.userId, id);
  }
}
