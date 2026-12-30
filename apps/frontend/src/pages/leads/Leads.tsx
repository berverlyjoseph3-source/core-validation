import React, { useMemo, useState, useEffect } from 'react';
import {
  Search,
  Plus,
  ArrowUpDown,
  Trash2,
  UserCheck,
  Mail,
  Calendar,
  HardDrive,
  Share2,
  Globe,
  CheckSquare,
  FileText,
  Bot,
  X,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { GlassPanel } from '../../components/common/DataViz';
import { useLeadsStore } from '../../store/leads.store';
import { AddLeadModal } from './AddLeadModal';
import type { Lead, LeadSource, LeadStatus, LeadSortKey, AssignedAgent } from '../../types/leads.types';
import { LEAD_SOURCE_LABELS } from '../../types/leads.types';

const formatMoney = (cents?: number) =>
  cents ? (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }) : '—';

const STATUS_STYLES: Record<LeadStatus, string> = {
  new: 'bg-blue-500/10 text-blue-400',
  contacted: 'bg-amber-500/10 text-amber-400',
  qualified: 'bg-emerald-500/10 text-emerald-400',
  unqualified: 'bg-secondary-500/10 text-secondary-400',
  converted: 'bg-purple-500/10 text-purple-400',
};

const AGENT_ICON: Record<AssignedAgent, React.ReactNode> = {
  email: <Mail className="h-3.5 w-3.5" />,
  calendar: <Calendar className="h-3.5 w-3.5" />,
  drive: <HardDrive className="h-3.5 w-3.5" />,
  social: <Share2 className="h-3.5 w-3.5" />,
  web: <Globe className="h-3.5 w-3.5" />,
  task: <CheckSquare className="h-3.5 w-3.5" />,
  content: <FileText className="h-3.5 w-3.5" />,
  orchestrator: <Bot className="h-3.5 w-3.5" />,
};

const ScoreBar: React.FC<{ score: number }> = ({ score }) => {
  const color = score >= 70 ? '#34d399' : score >= 40 ? '#f59e0b' : '#f87171';
  return (
    <div className="flex items-center gap-2 w-28">
      <div className="flex-1 h-1.5 rounded-full bg-surface-raised overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${score}%`, backgroundColor: color }} />
      </div>
      <span className="text-xs text-secondary-400 w-6 text-right">{score}</span>
    </div>
  );
};

const SortHeader: React.FC<{ label: string; sortKey: LeadSortKey; active: LeadSortKey; dir: 'asc' | 'desc'; onClick: (k: LeadSortKey) => void }> = ({
  label,
  sortKey,
  active,
  dir,
  onClick,
}) => (
  <button
    onClick={() => onClick(sortKey)}
    className={`flex items-center gap-1 hover:text-white transition-colors ${active === sortKey ? 'text-white' : ''}`}
  >
    {label}
    <ArrowUpDown className={`h-3 w-3 ${active === sortKey ? (dir === 'asc' ? 'rotate-180' : '') : 'opacity-40'}`} />
  </button>
);

export const Leads: React.FC = () => {
  const {
    leads,
    filters,
    sortKey,
    sortDir,
    selectedIds,
    isLoading,
    error,
    fetchAll,
    setSearchQuery,
    setStatusFilter,
    setSourceFilter,
    setSort,
    toggleSelect,
    selectAll,
    clearSelection,
    bulkSetStatus,
    bulkDelete,
    deleteLead,
    convertToContact,
  } = useLeadsStore();

  useEffect(() => {
    fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [justConverted, setJustConverted] = useState<string | null>(null);
  const [showAddLead, setShowAddLead] = useState(false);

  const filtered = useMemo(() => {
    const q = filters.searchQuery.toLowerCase();
    let result = leads.filter((l) => {
      const matchesQuery = !q || l.name.toLowerCase().includes(q) || l.email.toLowerCase().includes(q) || l.company?.toLowerCase().includes(q);
      const matchesStatus = !filters.status || l.status === filters.status;
      const matchesSource = !filters.source || l.source === filters.source;
      return matchesQuery && matchesStatus && matchesSource;
    });

    result = [...result].sort((a, b) => {
      const av = sortKey === 'createdAt' || sortKey === 'lastActivityAt' ? (a[sortKey]?.getTime() || 0) : a[sortKey];
      const bv = sortKey === 'createdAt' || sortKey === 'lastActivityAt' ? (b[sortKey]?.getTime() || 0) : b[sortKey];
      return sortDir === 'desc' ? bv - av : av - bv;
    });

    return result;
  }, [leads, filters, sortKey, sortDir]);

  const stats = useMemo(() => {
    const qualified = leads.filter((l) => l.status === 'qualified').length;
    const avgScore = leads.length ? Math.round(leads.reduce((sum, l) => sum + l.score, 0) / leads.length) : 0;
    const pipelineValue = leads.filter((l) => l.status !== 'unqualified' && l.status !== 'converted').reduce((sum, l) => sum + (l.estimatedValue || 0), 0);
    return { total: leads.length, qualified, avgScore, pipelineValue };
  }, [leads]);

  const allVisibleSelected = filtered.length > 0 && filtered.every((l) => selectedIds.includes(l.id));

  // Only shows the "converted" confirmation once the server has really created the contact.
  const handleConvert = async (lead: Lead) => {
    const converted = await convertToContact(lead.id);
    if (!converted) return;
    setJustConverted(lead.id);
    setTimeout(() => setJustConverted(null), 2500);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Leads</h1>
          <p className="text-secondary-400 text-sm mt-1">Score, qualify, and convert leads into CRM contacts.</p>
        </div>
        <button
          onClick={() => setShowAddLead(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-gradient text-white text-sm font-medium shadow-glow hover:opacity-90"
        >
          <Plus className="h-4 w-4" /> Add Lead
        </button>
      </div>

      {error && !isLoading && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <GlassPanel glow>
          <p className="text-secondary-400 text-sm mb-2">Total Leads</p>
          <p className="text-2xl font-bold text-white">{stats.total}</p>
        </GlassPanel>
        <GlassPanel glow>
          <p className="text-secondary-400 text-sm mb-2">Qualified</p>
          <p className="text-2xl font-bold text-white">{stats.qualified}</p>
        </GlassPanel>
        <GlassPanel glow>
          <p className="text-secondary-400 text-sm mb-2">Avg. Score</p>
          <p className="text-2xl font-bold text-white">{stats.avgScore}</p>
        </GlassPanel>
        <GlassPanel glow>
          <p className="text-secondary-400 text-sm mb-2">Open Pipeline</p>
          <p className="text-2xl font-bold text-white">{formatMoney(stats.pipelineValue)}</p>
        </GlassPanel>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-secondary-500" />
          <input
            value={filters.searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search leads…"
            className="w-full rounded-xl border border-surface-border bg-surface-card pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-secondary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
          />
        </div>
        <select
          value={filters.status || ''}
          onChange={(e) => setStatusFilter((e.target.value || undefined) as LeadStatus | undefined)}
          className="rounded-xl border border-surface-border bg-surface-card px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-primary-500"
        >
          <option value="">All statuses</option>
          <option value="new">New</option>
          <option value="contacted">Contacted</option>
          <option value="qualified">Qualified</option>
          <option value="unqualified">Unqualified</option>
          <option value="converted">Converted</option>
        </select>
        <select
          value={filters.source || ''}
          onChange={(e) => setSourceFilter((e.target.value || undefined) as LeadSource | undefined)}
          className="rounded-xl border border-surface-border bg-surface-card px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-primary-500"
        >
          <option value="">All sources</option>
          {Object.entries(LEAD_SOURCE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
      </div>

      {selectedIds.length > 0 && (
        <div className="flex items-center gap-3 rounded-xl border border-primary-500/30 bg-primary-500/10 px-4 py-2.5">
          <span className="text-sm text-primary-300">{selectedIds.length} selected</span>
          <div className="flex-1" />
          <button onClick={() => bulkSetStatus('contacted')} className="text-xs font-medium text-secondary-300 hover:text-white">
            Mark Contacted
          </button>
          <button onClick={() => bulkSetStatus('qualified')} className="text-xs font-medium text-secondary-300 hover:text-white">
            Mark Qualified
          </button>
          <button onClick={bulkDelete} className="text-xs font-medium text-red-400 hover:text-red-300 flex items-center gap-1">
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
          <button onClick={clearSelection} className="p-1 text-secondary-500 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="rounded-2xl border border-surface-border bg-surface-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-border text-left text-xs text-secondary-500 uppercase tracking-wide">
                <th className="px-4 py-3 w-10">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={() => (allVisibleSelected ? clearSelection() : selectAll(filtered.map((l) => l.id)))}
                    className="rounded border-surface-border"
                  />
                </th>
                <th className="px-4 py-3 font-medium">Lead</th>
                <th className="px-4 py-3 font-medium hidden md:table-cell">Source</th>
                <th className="px-4 py-3 font-medium hidden lg:table-cell">Agent</th>
                <th className="px-4 py-3 font-medium">
                  <SortHeader label="Score" sortKey="score" active={sortKey} dir={sortDir} onClick={setSort} />
                </th>
                <th className="px-4 py-3 font-medium hidden sm:table-cell">
                  <SortHeader label="Conv. %" sortKey="conversionProbability" active={sortKey} dir={sortDir} onClick={setSort} />
                </th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((lead) => (
                <tr key={lead.id} className="border-b border-surface-border/60 last:border-0 hover:bg-surface-raised/50 transition-colors">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(lead.id)}
                      onChange={() => toggleSelect(lead.id)}
                      className="rounded border-surface-border"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-white">{lead.name}</p>
                    <p className="text-xs text-secondary-500">{lead.company || lead.email}</p>
                  </td>
                  <td className="px-4 py-3 text-secondary-300 hidden md:table-cell">{LEAD_SOURCE_LABELS[lead.source]}</td>
                  <td className="px-4 py-3 hidden lg:table-cell">
                    {lead.assignedAgent && (
                      <span className="inline-flex items-center gap-1.5 text-secondary-400 text-xs capitalize">
                        {AGENT_ICON[lead.assignedAgent]} {lead.assignedAgent}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3"><ScoreBar score={lead.score} /></td>
                  <td className="px-4 py-3 text-secondary-300 hidden sm:table-cell">{lead.conversionProbability}%</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_STYLES[lead.status]}`}>
                      {lead.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {lead.status === 'converted' ? (
                        <span className="text-xs text-secondary-500">
                          {justConverted === lead.id ? 'Converted!' : '—'}
                        </span>
                      ) : (
                        <button
                          onClick={() => handleConvert(lead)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary-400 hover:text-primary-300"
                        >
                          <UserCheck className="h-3.5 w-3.5" /> Convert
                        </button>
                      )}
                      <button onClick={() => deleteLead(lead.id)} className="p-1 text-secondary-500 hover:text-red-400">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-secondary-500">
                    {leads.length === 0 ? 'No leads yet. Add a lead to get started.' : 'No leads match your filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      {showAddLead && <AddLeadModal onClose={() => setShowAddLead(false)} />}
    </div>
  );
};

export default Leads;
