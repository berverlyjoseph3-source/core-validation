import React, { useState } from 'react';
import { Bars, Stat, card } from '../reports/parts';
import { useReport, type Totals } from '../reports/useReport';

const METRICS: [keyof Totals, string][] = [
  ['leads', 'New leads'],
  ['converted', 'Leads converted'],
  ['contacts', 'New contacts'],
  ['dealsWon', 'Deals won'],
  ['appointments', 'Appointments booked'],
  ['messages', 'Messages recorded'],
];
const SERIES = [['leads', 'Leads', '#a855f7'], ['appointments', 'Appointments', '#34d399'], ['messages', 'Messages', '#60a5fa']] as const;

export const Analytics: React.FC = () => {
  const [days, setDays] = useState(30);
  const { report, error, isLoading } = useReport(days);
  const peak = Math.max(1, ...(report?.daily ?? []).map((d) => d.leads + d.appointments + d.messages));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Analytics</h1>
          <p className="text-sm text-secondary-400">What changed over time.</p>
        </div>
        <select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white">
          {[7, 30, 90].map((d) => <option key={d} value={d}>Last {d} days</option>)}
        </select>
      </div>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {isLoading && <p className="text-sm text-secondary-500">Loading…</p>}
      {report && (
        <>
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-3">
            {METRICS.map(([key, label]) => (
              <Stat key={key} label={label} value={report.current[key]} note={`${report.previous[key]} in the ${days} days before`} />
            ))}
          </div>
          <div className={card}>
            <h2 className="font-semibold text-white mb-1">Daily activity</h2>
            <div className="flex gap-4 text-xs text-secondary-400 mb-3">
              {SERIES.map(([key, label, color]) => (
                <span key={key}><span className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: color }} />{label}</span>
              ))}
            </div>
            <div className="flex items-end gap-px h-40" role="img" aria-label={`Daily activity for the last ${days} days`}>
              {report.daily.map((d) => (
                <div key={d.date} className="flex-1 flex flex-col justify-end h-full" title={`${d.date}: ${d.leads} leads, ${d.appointments} appointments, ${d.messages} messages`}>
                  {SERIES.map(([key, , color]) => <div key={key} style={{ height: `${(d[key] / peak) * 100}%`, background: color }} />)}
                </div>
              ))}
            </div>
            <div className="flex justify-between text-xs text-secondary-500 mt-1">
              <span>{report.daily[0]?.date}</span>
              <span>{report.daily[report.daily.length - 1]?.date}</span>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Bars title="Where leads came from (all time)" rows={report.leadsBySource} />
            <Bars title="Conversations by channel (all time)" rows={report.conversationsByChannel} />
          </div>
        </>
      )}
    </div>
  );
};

export default Analytics;
