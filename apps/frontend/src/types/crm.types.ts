
/**
 * Deal pipeline stage
 */
export type DealStage = 'lead' | 'qualified' | 'proposal' | 'negotiation' | 'won' | 'lost';

export const DEAL_STAGES: { id: DealStage; label: string }[] = [
  { id: 'lead', label: 'Lead' },
  { id: 'qualified', label: 'Qualified' },
  { id: 'proposal', label: 'Proposal' },
  { id: 'negotiation', label: 'Negotiation' },
  { id: 'won', label: 'Won' },
  { id: 'lost', label: 'Lost' },
];

export type ContactStatus = 'active' | 'lead' | 'customer' | 'churned';

export type CompanySize = 'startup' | 'small' | 'medium' | 'enterprise';

export interface Company {
  id: string;
  name: string;
  domain?: string;
  industry?: string;
  size?: CompanySize;
  location?: string;
  createdAt: Date;
}

export interface Contact {
  id: string;
  name: string;
  email: string;
  phone?: string;
  title?: string;
  companyId?: string;
  status: ContactStatus;
  tags: string[];
  avatarColor: string;
  lastActivityAt?: Date;
  createdAt: Date;
}

export interface Deal {
  id: string;
  title: string;
  contactId: string;
  companyId?: string;
  stage: DealStage;
  value: number; // cents
  currency: string;
  probability: number; // 0-100
  expectedCloseDate?: Date;
  ownerName?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type ActivityType = 'note' | 'call' | 'email' | 'meeting' | 'stage_change' | 'task';

export interface Activity {
  id: string;
  contactId: string;
  type: ActivityType;
  content: string;
  authorName: string;
  createdAt: Date;
}

export interface CrmFilters {
  searchQuery: string;
  status?: ContactStatus;
}
