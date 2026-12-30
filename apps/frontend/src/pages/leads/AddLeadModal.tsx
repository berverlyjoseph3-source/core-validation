import React, { useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { useLeadsStore } from '../../store/leads.store';
import { LEAD_SOURCE_LABELS } from '../../types/leads.types';
import type { LeadSource } from '../../types/leads.types';

export const AddLeadModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const addLead = useLeadsStore((s) => s.addLead);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [source, setSource] = useState<LeadSource>('website');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = name.trim() !== '' && email.trim() !== '' && !submitting;

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    const created = await addLead({ name: name.trim(), email: email.trim(), company, source });
    setSubmitting(false);
    if (created) onClose();
    else setError(useLeadsStore.getState().error || 'Could not add the lead. Please try again.');
  };

  const field = 'w-full rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white placeholder:text-secondary-500 focus:outline-none focus:ring-1 focus:ring-primary-500';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" aria-label="Add lead" className="relative w-full max-w-md rounded-2xl border border-surface-border bg-surface-card p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">Add lead</h2>
          <button aria-label="Close" onClick={onClose} className="p-1 text-secondary-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        {error && (
          <div role="alert" className="mb-3 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {error}
          </div>
        )}
        <div className="space-y-3">
          <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" className={field} />
          <input aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" className={field} />
          <input aria-label="Company" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company (optional)" className={field} />
          <select aria-label="Source" value={source} onChange={(e) => setSource(e.target.value as LeadSource)} className={field}>
            {(Object.keys(LEAD_SOURCE_LABELS) as LeadSource[]).map((s) => (
              <option key={s} value={s}>
                {LEAD_SOURCE_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <button
          onClick={handleSubmit}
          disabled={!canSubmit}
          className="mt-4 w-full py-2.5 rounded-xl bg-brand-gradient text-white text-sm font-medium disabled:opacity-40 hover:opacity-90"
        >
          {submitting ? 'Adding…' : 'Add lead'}
        </button>
      </div>
    </div>
  );
};
