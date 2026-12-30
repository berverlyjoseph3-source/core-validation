import React, { useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { useCrmStore } from '../../store/crm.store';

// Dialog for adding a deal to an existing contact. The value is entered in dollars.
export const AddDealModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const contacts = useCrmStore((s) => s.contacts);
  const addDeal = useCrmStore((s) => s.addDeal);
  const [title, setTitle] = useState('');
  const [contactId, setContactId] = useState(contacts[0]?.id ?? '');
  const [value, setValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dollars = value.trim() === '' ? 0 : Number(value);
  const valueOk = Number.isFinite(dollars) && dollars >= 0 && dollars <= 20_000_000;
  const canSubmit = title.trim() !== '' && contactId !== '' && valueOk && !submitting;

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    const created = await addDeal({ title: title.trim(), contactId, valueCents: Math.round(dollars * 100) });
    setSubmitting(false);
    if (created) onClose();
    else setError(useCrmStore.getState().error || 'Could not add the deal. Please try again.');
  };

  const field = 'w-full rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white placeholder:text-secondary-500 focus:outline-none focus:ring-1 focus:ring-primary-500';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" aria-label="Add deal" className="relative w-full max-w-md rounded-2xl border border-surface-border bg-surface-card p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">Add deal</h2>
          <button aria-label="Close" onClick={onClose} className="p-1 text-secondary-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        {contacts.length === 0 ? (
          <p className="text-sm text-secondary-300">Add a contact first: every deal belongs to a contact.</p>
        ) : (
          <>
            {error && (
              <div role="alert" className="mb-3 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {error}
              </div>
            )}
            <div className="space-y-3">
              <input aria-label="Deal title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Deal title" className={field} />
              <select aria-label="Contact" value={contactId} onChange={(e) => setContactId(e.target.value)} className={field}>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input aria-label="Value in dollars" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Value in dollars (optional)" className={field} />
              {!valueOk && <p className="text-xs text-red-300">Enter an amount between 0 and 20,000,000.</p>}
            </div>
            <button
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="mt-4 w-full py-2.5 rounded-xl bg-brand-gradient text-white text-sm font-medium disabled:opacity-40 hover:opacity-90"
            >
              {submitting ? 'Adding…' : 'Add deal'}
            </button>
          </>
        )}
      </div>
    </div>
  );
};
