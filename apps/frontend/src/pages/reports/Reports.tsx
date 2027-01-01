import React from 'react';
import { reportCsv } from './csv';
import { Bars, Stat, card, words } from './parts';
import { useReport } from './useReport';

export const Reports: React.FC = () => {
  const { report, error, isLoading } = useReport(30);

  const download = () => {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([reportCsv(report)], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Reports</h1>
          <p className="text-sm text-secondary-400">Where this workspace stands now.</p>
        </div>
        <button onClick={download} disabled={!report} className="rounded-xl bg-brand-gradient px-4 py-2 text-sm font-medium text-white disabled:opacity-40">
          Download CSV
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {isLoading && <p className="text-sm text-secondary-500">Loading…</p>}
      {report && (
        <>
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-3">
            <Stat label="Upcoming appointments" value={report.snapshot.upcomingAppointments} />
            <Stat label="Unread conversations" value={report.snapshot.unreadConversations} />
            <Stat label="Team members" value={report.snapshot.teamMembers} />
          </div>
          <div className={card}>
            <h2 className="font-semibold text-white mb-3">Deal pipeline</h2>
            {report.pipeline.length === 0 ? (
              <p className="text-sm text-secondary-500">No deals yet.</p>
            ) : (
              <table className="w-full text-sm text-secondary-300">
                <thead>
                  <tr className="text-left text-secondary-500"><th>Stage</th><th>Deals</th><th className="text-right">Value</th></tr>
                </thead>
                <tbody>
                  {report.pipeline.map((p) => (
                    <tr key={`${p.stage}-${p.currency}`}>
                      <td>{words(p.stage)}</td>
                      <td>{p.count}</td>
                      <td className="text-right">{p.currency} {(p.valueCents / 100).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Bars title="Leads by status" rows={report.leadsByStatus} />
            <Bars title="Appointments" rows={report.appointmentsByStatus} />
          </div>
        </>
      )}
    </div>
  );
};

export default Reports;
