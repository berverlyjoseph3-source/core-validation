import React from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../store/auth.store';
import { Stat, card } from '../reports/parts';
import { useReport, type Report } from '../reports/useReport';
import { useUpcoming } from './useUpcoming';

const action = 'rounded-xl border border-surface-border bg-surface-card px-4 py-3 text-sm font-medium text-white hover:bg-surface-raised';
const ACTIONS = [
  ['Add a lead', '/leads'],
  ['Add a contact or deal', '/crm'],
  ['Book an appointment', '/appointments'],
  ['Record a message', '/messages'],
  ['Invite a teammate', '/team'],
] as const;

/** Value of deals still open, one figure per currency. */
export function openPipeline(pipeline: Report['pipeline']): string {
  const totals = new Map<string, number>();
  pipeline
    .filter((p) => p.stage !== 'WON' && p.stage !== 'LOST')
    .forEach((p) => totals.set(p.currency, (totals.get(p.currency) ?? 0) + p.valueCents));
  return [...totals].map(([currency, cents]) => `${currency} ${(cents / 100).toLocaleString('en-US')}`).join(' · ') || '—';
}

export const Dashboard: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const { report, error } = useReport(7);
  const upcoming = useUpcoming();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Welcome{user?.name ? `, ${user.name}` : ''}</h1>
        <p className="text-sm text-secondary-400">What is happening in your workspace. Signed in as {user?.email}.</p>
      </div>

      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}

      {report && (
        <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
          <Stat label="New leads" value={report.current.leads} note="last 7 days" />
          <Stat label="Upcoming appointments" value={report.snapshot.upcomingAppointments} />
          <Stat label="Unread conversations" value={report.snapshot.unreadConversations} />
          <div className={card}>
            <p className="text-sm text-secondary-400">Open deals</p>
            <p className="text-xl font-bold text-white break-words" data-testid="open-pipeline">{openPipeline(report.pipeline)}</p>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className={card}>
          <div className="flex justify-between mb-3">
            <h2 className="font-semibold text-white">Next appointments</h2>
            <Link to="/appointments" className="text-sm text-primary-400 hover:underline">View all</Link>
          </div>
          {upcoming.failed && <p className="text-sm text-red-300">Could not load appointments.</p>}
          {!upcoming.failed && !upcoming.items && <p className="text-sm text-secondary-500">Loading…</p>}
          {upcoming.items?.length === 0 && <p className="text-sm text-secondary-500">Nothing booked.</p>}
          {upcoming.items?.map((a) => (
            <div key={a.id} className="flex justify-between gap-3 border-t border-surface-border py-2 text-sm">
              <span className="text-white truncate">{a.title}{a.contactName ? ` · ${a.contactName}` : ''}</span>
              <span className="text-secondary-400 shrink-0">
                {new Date(a.startTime).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
              </span>
            </div>
          ))}
        </div>

        <div className={card}>
          <h2 className="font-semibold text-white mb-3">Quick actions</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {ACTIONS.map(([label, to]) => <Link key={to} to={to} className={action}>{label}</Link>)}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
