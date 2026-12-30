
export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'unqualified' | 'converted';

export type LeadSource = 'website' | 'referral' | 'cold_outreach' | 'social' | 'event' | 'agent_generated';

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  website: 'Website',
  referral: 'Referral',
  cold_outreach: 'Cold Outreach',
  social: 'Social',
  event: 'Event',
  agent_generated: 'AI Agent',
};

// Matches the agent types already used across the AI Agents section, so a
// lead's "surfaced/nurtured by" field lines up with the real agent roster.
export type AssignedAgent = 'email' | 'calendar' | 'drive' | 'social' | 'web' | 'task' | 'content' | 'orchestrator';

export interface Lead {
  id: string;
  name: string;
  email: string;
  company?: string;
  source: LeadSource;
  status: LeadStatus;
  score: number; // 0-100
  conversionProbability: number; // 0-100
  assignedAgent?: AssignedAgent;
  estimatedValue?: number; // cents
  lastActivityAt?: Date;
  createdAt: Date;
}

export interface LeadFilters {
  searchQuery: string;
  status?: LeadStatus;
  source?: LeadSource;
}

export type LeadSortKey = 'score' | 'conversionProbability' | 'createdAt' | 'lastActivityAt';
