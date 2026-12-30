import React, { useMemo, useState, useEffect } from 'react';
import {
  Search,
  Plus,
  Building2,
  Phone,
  Mail,
  X,
  MoreHorizontal,
  ArrowRight,
  DollarSign,
  Users,
  TrendingUp,
  Target,
  PhoneCall,
  Video,
  StickyNote,
  RefreshCw,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { GlassPanel } from '../../components/common/DataViz';
import { useCrmStore } from '../../store/crm.store';
import { AddContactModal } from './AddContactModal';
import { AddDealModal } from './AddDealModal';
import type { Contact, ContactStatus, Deal, DealStage } from '../../types/crm.types';
import { DEAL_STAGES } from '../../types/crm.types';

// ============================================
// Helpers
// ============================================

const formatMoney = (cents: number) =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

const STATUS_STYLES: Record<ContactStatus, string> = {
  active: 'bg-blue-500/10 text-blue-400',
  lead: 'bg-amber-500/10 text-amber-400',
  customer: 'bg-emerald-500/10 text-emerald-400',
  churned: 'bg-red-500/10 text-red-400',
};

const ACTIVITY_ICON: Record<string, React.ReactNode> = {
  note: <StickyNote className="h-3.5 w-3.5" />,
  call: <PhoneCall className="h-3.5 w-3.5" />,
  email: <Mail className="h-3.5 w-3.5" />,
  meeting: <Video className="h-3.5 w-3.5" />,
  stage_change: <RefreshCw className="h-3.5 w-3.5" />,
  task: <Target className="h-3.5 w-3.5" />,
};

function Initials({ name, color }: { name: string; color: string }) {
  const initials = name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <div
      className="h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-xs font-semibold text-white"
      style={{ backgroundColor: color }}
    >
      {initials}
    </div>
  );
}

// ============================================
// Contact Detail Drawer
// ============================================

const ContactDrawer: React.FC<{ contact: Contact; onClose: () => void }> = ({ contact, onClose }) => {
  const { getCompany, getDealsForContact, getActivitiesForContact, addActivity, loadActivities } = useCrmStore();
  const [note, setNote] = useState('');

  // The timeline is not part of the contact list, so load it when the drawer opens.
  useEffect(() => {
    loadActivities(contact.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contact.id]);
  const company = getCompany(contact.companyId);
  const deals = getDealsForContact(contact.id);
  const activities = getActivitiesForContact(contact.id);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md h-full bg-surface-card border-l border-surface-border overflow-y-auto">
        <div className="sticky top-0 bg-surface-card/95 backdrop-blur border-b border-surface-border p-5 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <Initials name={contact.name} color={contact.avatarColor} />
            <div>
              <p className="font-semibold text-white">{contact.name}</p>
              <p className="text-sm text-secondary-400">{contact.title}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-surface-raised text-secondary-400">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-6">
          <div>
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_STYLES[contact.status]}`}>
              {contact.status}
            </span>
            <div className="mt-3 space-y-2 text-sm">
              <a href={`mailto:${contact.email}`} className="flex items-center gap-2 text-secondary-300 hover:text-primary-400">
                <Mail className="h-3.5 w-3.5" /> {contact.email}
              </a>
              {contact.phone && (
                <a href={`tel:${contact.phone}`} className="flex items-center gap-2 text-secondary-300 hover:text-primary-400">
                  <Phone className="h-3.5 w-3.5" /> {contact.phone}
                </a>
              )}
              {company && (
                <div className="flex items-center gap-2 text-secondary-300">
                  <Building2 className="h-3.5 w-3.5" /> {company.name}
                </div>
              )}
            </div>
          </div>

          {deals.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-secondary-500 uppercase tracking-wide mb-2">Deals</p>
              <div className="space-y-2">
                {deals.map((deal) => (
                  <div key={deal.id} className="rounded-xl border border-surface-border bg-surface-raised/50 p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium text-white">{deal.title}</p>
                      <p className="text-sm font-semibold text-primary-400">{formatMoney(deal.value)}</p>
                    </div>
                    <p className="text-xs text-secondary-500 mt-1 capitalize">{deal.stage} · {deal.probability}% probability</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="text-xs font-semibold text-secondary-500 uppercase tracking-wide mb-2">Add a note</p>
            <div className="flex gap-2">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Log a call, note, or update…"
                className="flex-1 rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white placeholder:text-secondary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && note.trim()) {
                    addActivity(contact.id, note.trim());
                    setNote('');
                  }
                }}
              />
              <button
                onClick={() => {
                  if (note.trim()) {
                    addActivity(contact.id, note.trim());
                    setNote('');
                  }
                }}
                className="px-3 rounded-lg bg-primary-500/15 text-primary-400 text-sm font-medium hover:bg-primary-500/25"
              >
                Add
              </button>
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-secondary-500 uppercase tracking-wide mb-3">Activity</p>
            <div className="space-y-4">
              {activities.length === 0 && <p className="text-sm text-secondary-500">No activity yet.</p>}
              {activities.map((activity) => (
                <div key={activity.id} className="flex gap-3">
                  <div className="h-7 w-7 shrink-0 rounded-full bg-surface-raised flex items-center justify-center text-secondary-400">
                    {ACTIVITY_ICON[activity.type]}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-secondary-200">{activity.content}</p>
                    <p className="text-xs text-secondary-500 mt-0.5">
                      {activity.authorName} · {formatDistanceToNow(activity.createdAt, { addSuffix: true })}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================
// Contacts Table
// ============================================

const ContactsTable: React.FC<{ onSelect: (c: Contact) => void }> = ({ onSelect }) => {
  const { contacts, companies, filters, setSearchQuery, setStatusFilter } = useCrmStore();

  const filtered = useMemo(() => {
    const q = filters.searchQuery.toLowerCase();
    return contacts.filter((c) => {
      const matchesQuery = !q || c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q);
      const matchesStatus = !filters.status || c.status === filters.status;
      return matchesQuery && matchesStatus;
    });
  }, [contacts, filters]);

  const companyName = (id?: string) => companies.find((c) => c.id === id)?.name || '—';

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-secondary-500" />
          <input
            value={filters.searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search contacts…"
            className="w-full rounded-xl border border-surface-border bg-surface-card pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-secondary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
          />
        </div>
        <select
          value={filters.status || ''}
          onChange={(e) => setStatusFilter((e.target.value || undefined) as ContactStatus | undefined)}
          className="rounded-xl border border-surface-border bg-surface-card px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-primary-500"
        >
          <option value="">All statuses</option>
          <option value="lead">Lead</option>
          <option value="active">Active</option>
          <option value="customer">Customer</option>
          <option value="churned">Churned</option>
        </select>
      </div>

      <div className="rounded-2xl border border-surface-border bg-surface-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-border text-left text-xs text-secondary-500 uppercase tracking-wide">
                <th className="px-4 py-3 font-medium">Contact</th>
                <th className="px-4 py-3 font-medium hidden md:table-cell">Company</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium hidden sm:table-cell">Last activity</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((contact) => (
                <tr
                  key={contact.id}
                  onClick={() => onSelect(contact)}
                  className="border-b border-surface-border/60 last:border-0 hover:bg-surface-raised/50 cursor-pointer transition-colors"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Initials name={contact.name} color={contact.avatarColor} />
                      <div className="min-w-0">
                        <p className="font-medium text-white truncate">{contact.name}</p>
                        <p className="text-xs text-secondary-500 truncate">{contact.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-secondary-300 hidden md:table-cell">{companyName(contact.companyId)}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_STYLES[contact.status]}`}>
                      {contact.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-secondary-500 hidden sm:table-cell">
                    {contact.lastActivityAt ? formatDistanceToNow(contact.lastActivityAt, { addSuffix: true }) : '—'}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-secondary-500">
                    {contacts.length === 0 ? 'No contacts yet. Add your first contact to get started.' : 'No contacts match your search.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ============================================
// Pipeline (click-to-move — no drag-and-drop dependency exists in this repo)
// ============================================

const PipelineBoard: React.FC = () => {
  const { deals, contacts, moveDeal } = useCrmStore();
  const [openMenuFor, setOpenMenuFor] = useState<string | null>(null);

  const contactName = (id: string) => contacts.find((c) => c.id === id)?.name || 'Unknown';

  const dealsByStage = useMemo(() => {
    const map: Record<DealStage, Deal[]> = { lead: [], qualified: [], proposal: [], negotiation: [], won: [], lost: [] };
    deals.forEach((d) => map[d.stage].push(d));
    return map;
  }, [deals]);

  return (
    <div className="flex gap-4 overflow-x-auto pb-2">
      {DEAL_STAGES.map((stage) => {
        const stageDeals = dealsByStage[stage.id];
        const stageValue = stageDeals.reduce((sum, d) => sum + d.value, 0);
        return (
          <div key={stage.id} className="w-72 shrink-0">
            <div className="flex items-center justify-between mb-3 px-1">
              <p className="text-sm font-semibold text-white">{stage.label}</p>
              <span className="text-xs text-secondary-500">{stageDeals.length} · {formatMoney(stageValue)}</span>
            </div>
            <div className="space-y-2 min-h-[80px]">
              {stageDeals.map((deal) => (
                <div key={deal.id} className="relative rounded-xl border border-surface-border bg-surface-card p-3 group">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium text-white leading-snug">{deal.title}</p>
                    <button
                      onClick={() => setOpenMenuFor(openMenuFor === deal.id ? null : deal.id)}
                      className="shrink-0 p-1 rounded-md text-secondary-500 hover:bg-surface-raised hover:text-white"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  </div>
                  <p className="text-xs text-secondary-500 mt-1">{contactName(deal.contactId)}</p>
                  <div className="flex items-center justify-between mt-2">
                    <span className="text-sm font-semibold text-primary-400">{formatMoney(deal.value)}</span>
                    <span className="text-xs text-secondary-500">{deal.probability}%</span>
                  </div>

                  {openMenuFor === deal.id && (
                    <div className="absolute right-2 top-9 z-10 w-40 rounded-lg border border-surface-border bg-surface-raised shadow-glow py-1">
                      {DEAL_STAGES.filter((s) => s.id !== deal.stage).map((s) => (
                        <button
                          key={s.id}
                          onClick={() => {
                            moveDeal(deal.id, s.id);
                            setOpenMenuFor(null);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-secondary-300 hover:bg-surface-card hover:text-white text-left"
                        >
                          <ArrowRight className="h-3 w-3" /> Move to {s.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {stageDeals.length === 0 && (
                <div className="rounded-xl border border-dashed border-surface-border/60 p-4 text-center text-xs text-secondary-600">
                  No deals
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ============================================
// Main Page
// ============================================

export const CRM: React.FC = () => {
  const { contacts, deals, fetchAll, isLoading, error } = useCrmStore();
  const [tab, setTab] = useState<'contacts' | 'pipeline'>('contacts');
  const [showAddContact, setShowAddContact] = useState(false);
  const [showAddDeal, setShowAddDeal] = useState(false);
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null);

  useEffect(() => {
    fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stats = useMemo(() => {
    const openDeals = deals.filter((d) => d.stage !== 'won' && d.stage !== 'lost');
    const wonDeals = deals.filter((d) => d.stage === 'won');
    const pipelineValue = openDeals.reduce((sum, d) => sum + d.value, 0);
    const wonValue = wonDeals.reduce((sum, d) => sum + d.value, 0);
    return { totalContacts: contacts.length, openDeals: openDeals.length, pipelineValue, wonValue };
  }, [contacts, deals]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">CRM</h1>
          <p className="text-secondary-400 text-sm mt-1">Contacts, companies, and deal pipeline in one place.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setShowAddDeal(true)} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-surface-border text-secondary-200 text-sm font-medium hover:text-white">
            <Plus className="h-4 w-4" /> Add Deal
          </button>
          <button onClick={() => setShowAddContact(true)} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-gradient text-white text-sm font-medium shadow-glow hover:opacity-90">
          <Plus className="h-4 w-4" /> Add Contact
        </button>
        </div>
      </div>

      {error && !isLoading && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <GlassPanel glow>
          <div className="flex items-center gap-2 text-secondary-400 text-sm mb-2">
            <Users className="h-4 w-4" /> Contacts
          </div>
          <p className="text-2xl font-bold text-white">{stats.totalContacts}</p>
        </GlassPanel>
        <GlassPanel glow>
          <div className="flex items-center gap-2 text-secondary-400 text-sm mb-2">
            <Target className="h-4 w-4" /> Open Deals
          </div>
          <p className="text-2xl font-bold text-white">{stats.openDeals}</p>
        </GlassPanel>
        <GlassPanel glow>
          <div className="flex items-center gap-2 text-secondary-400 text-sm mb-2">
            <DollarSign className="h-4 w-4" /> Pipeline Value
          </div>
          <p className="text-2xl font-bold text-white">{formatMoney(stats.pipelineValue)}</p>
        </GlassPanel>
        <GlassPanel glow>
          <div className="flex items-center gap-2 text-secondary-400 text-sm mb-2">
            <TrendingUp className="h-4 w-4" /> Won (all time)
          </div>
          <p className="text-2xl font-bold text-white">{formatMoney(stats.wonValue)}</p>
        </GlassPanel>
      </div>

      <div className="flex gap-1 border-b border-surface-border">
        {(['contacts', 'pipeline'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors capitalize ${
              tab === t ? 'border-primary-500 text-white' : 'border-transparent text-secondary-500 hover:text-secondary-300'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'contacts' ? <ContactsTable onSelect={setSelectedContact} /> : <PipelineBoard />}

      {showAddContact && <AddContactModal onClose={() => setShowAddContact(false)} />}
      {showAddDeal && <AddDealModal onClose={() => setShowAddDeal(false)} />}
      {selectedContact && <ContactDrawer contact={selectedContact} onClose={() => setSelectedContact(null)} />}
    </div>
  );
};

export default CRM;
