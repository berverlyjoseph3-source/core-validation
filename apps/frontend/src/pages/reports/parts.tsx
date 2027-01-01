import React from 'react';
import type { Count } from './useReport';

export const words = (value: string) => value.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
export const card = 'rounded-2xl border border-surface-border bg-surface-card p-5';

export const Stat: React.FC<{ label: string; value: number; note?: string }> = ({ label, value, note }) => (
  <div className={card}>
    <p className="text-sm text-secondary-400">{label}</p>
    <p className="text-2xl font-bold text-white" data-testid={`stat-${label}`}>{value}</p>
    {note && <p className="text-xs text-secondary-500">{note}</p>}
  </div>
);

export const Bars: React.FC<{ title: string; rows: Count[] }> = ({ title, rows }) => {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className={card}>
      <h2 className="font-semibold text-white mb-3">{title}</h2>
      {rows.length === 0 && <p className="text-sm text-secondary-500">Nothing yet.</p>}
      {rows.map((row) => (
        <div key={row.label} className="mb-2">
          <div className="flex justify-between text-sm text-secondary-300">
            <span>{words(row.label)}</span>
            <span>{row.count}</span>
          </div>
          <div className="h-2 rounded-full bg-surface-raised">
            <div className="h-2 rounded-full bg-brand-gradient" style={{ width: `${(row.count / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
};
