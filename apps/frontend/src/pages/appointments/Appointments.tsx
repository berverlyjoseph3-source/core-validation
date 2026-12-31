import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, MapPin, Plus, Trash2, X, Check, Ban, CheckCheck } from 'lucide-react';
import { format, isToday, isTomorrow, addHours, addMinutes } from 'date-fns';
import { GlassPanel } from '../../components/common/DataViz';
import { useAppointmentsStore } from '../../store/appointments.store';
import type { AppointmentStatus } from '../../types/appointments.types';

const STATUS_STYLES: Record<AppointmentStatus, string> = {
  scheduled: 'bg-blue-500/10 text-blue-400',
  confirmed: 'bg-emerald-500/10 text-emerald-400',
  cancelled: 'bg-red-500/10 text-red-400',
  completed: 'bg-secondary-500/10 text-secondary-400',
};

function dayLabel(date: Date): string {
  if (isToday(date)) return 'Today';
  if (isTomorrow(date)) return 'Tomorrow';
  return format(date, 'EEEE, MMM d');
}

const NewAppointmentModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { createAppointment, busy, error } = useAppointmentsStore();
  const [title, setTitle] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [location, setLocation] = useState('');
  const [startTime, setStartTime] = useState(() => {
    const d = addHours(new Date(), 1);
    d.setMinutes(0, 0, 0);
    // datetime-local holds local time; toISOString() would show UTC.
    return format(d, "yyyy-MM-dd'T'HH:mm");
  });
  const [minutes, setMinutes] = useState(60);
  // A save that finishes after this dialog was closed must not close a newer one.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !startTime) return;
    const start = new Date(startTime);
    const result = await createAppointment({
      title: title.trim(),
      contactName: contactName || undefined,
      contactEmail: contactEmail || undefined,
      location: location || undefined,
      startTime: start,
      endTime: addMinutes(start, minutes),
    });
    // What was typed stays in the dialog unless the server saved it.
    if (mounted.current && (result === 'saved' || result === 'stale')) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-2xl border border-surface-border bg-surface-card p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">New Appointment</h2>
          <button aria-label="Close" onClick={onClose} className="p-1 text-secondary-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit}>
        <div className="space-y-3">
          <input
            aria-label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title (e.g. Discovery call)"
            className="w-full rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white placeholder:text-secondary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
          />
          <input
            aria-label="Contact name"
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            placeholder="Contact name"
            className="w-full rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white placeholder:text-secondary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
          />
          <input
            type="email"
            aria-label="Contact email"
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
            placeholder="Contact email"
            className="w-full rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white placeholder:text-secondary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
          />
          <input
            aria-label="Location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Location / link"
            className="w-full rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white placeholder:text-secondary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
          />
          <input
            type="datetime-local"
            aria-label="Starts"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            className="w-full rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-primary-500"
          />
          <select
            aria-label="Duration"
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
            className="w-full rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white"
          >
            {[15, 30, 45, 60, 90, 120].map((m) => (
              <option key={m} value={m}>{m} minutes</option>
            ))}
          </select>
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        </div>
        <button
          type="submit"
          disabled={!title.trim() || busy.new}
          className="mt-4 w-full py-2.5 rounded-xl bg-brand-gradient text-white text-sm font-medium disabled:opacity-40 hover:opacity-90"
        >
          Schedule
        </button>
        </form>
      </div>
    </div>
  );
};

export const Appointments: React.FC = () => {
  const { appointments, fetchAll, isLoading, error, busy, updateStatus, deleteAppointment } = useAppointmentsStore();
  const [showModal, setShowModal] = useState(false);

  useEffect(() => {
    fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Upcoming: not over, and still on. Everything else is kept below as history.
  const { grouped, history } = useMemo(() => {
    const now = new Date();
    const isUpcoming = (a: (typeof appointments)[number]) =>
      a.endTime > now && a.status !== 'cancelled' && a.status !== 'completed';
    const groups = new Map<string, typeof appointments>();
    appointments.filter(isUpcoming).forEach((a) => {
      const key = format(a.startTime, 'yyyy-MM-dd');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(a);
    });
    return { grouped: Array.from(groups.entries()), history: appointments.filter((a) => !isUpcoming(a)).reverse() };
  }, [appointments]);

  const remove = (id: string, title: string) => {
    if (window.confirm(`Delete "${title}" permanently?`)) void deleteAppointment(id);
  };

  const row = (appt: (typeof appointments)[number], showDate: boolean) => (
    <div key={appt.id} data-testid="appointment" className="flex flex-wrap items-center gap-3 rounded-xl border border-surface-border bg-surface-card p-4">
      <div className="flex flex-col items-center justify-center w-16 shrink-0 text-center">
        <Clock className="h-4 w-4 text-secondary-500 mb-1" />
        <span className="text-xs text-secondary-400">{format(appt.startTime, 'h:mm a')}</span>
        {showDate && <span className="text-xs text-secondary-500">{format(appt.startTime, 'MMM d')}</span>}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-white truncate">{appt.title}</p>
        <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-secondary-500">
          {appt.contactName && <span>{appt.contactName}</span>}
          {appt.location && (
            <span className="flex items-center gap-1">
              <MapPin className="h-3 w-3" /> {appt.location}
            </span>
          )}
        </div>
      </div>
      <span className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${STATUS_STYLES[appt.status]}`}>{appt.status}</span>
      {appt.status === 'scheduled' && (
        <button disabled={busy[appt.id]} onClick={() => updateStatus(appt.id, 'confirmed')} aria-label="Confirm" title="Confirm" className="p-1.5 rounded-lg text-emerald-400 hover:bg-emerald-500/10">
          <Check className="h-4 w-4" />
        </button>
      )}
      {(appt.status === 'scheduled' || appt.status === 'confirmed') && (
        <>
          <button disabled={busy[appt.id]} onClick={() => updateStatus(appt.id, 'completed')} aria-label="Mark completed" title="Mark completed" className="p-1.5 rounded-lg text-secondary-400 hover:bg-secondary-500/10">
            <CheckCheck className="h-4 w-4" />
          </button>
          <button disabled={busy[appt.id]} onClick={() => updateStatus(appt.id, 'cancelled')} aria-label="Cancel appointment" title="Cancel appointment" className="p-1.5 rounded-lg text-amber-400 hover:bg-amber-500/10">
            <Ban className="h-4 w-4" />
          </button>
        </>
      )}
      <button disabled={busy[appt.id]} onClick={() => remove(appt.id, appt.title)} aria-label="Delete" title="Delete" className="p-1.5 rounded-lg text-secondary-500 hover:text-red-400 hover:bg-red-500/10">
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );

  const stats = useMemo(() => {
    const today = appointments.filter((a) => isToday(a.startTime) && a.status !== 'cancelled').length;
    const confirmed = appointments.filter((a) => a.status === 'confirmed' && a.endTime > new Date()).length;
    const upcoming = appointments.filter((a) => a.startTime > new Date() && a.status !== 'cancelled' && a.status !== 'completed').length;
    return { today, confirmed, upcoming };
  }, [appointments]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Appointments</h1>
          <p className="text-secondary-400 text-sm mt-1">Your upcoming meetings and calls.</p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-gradient text-white text-sm font-medium shadow-glow hover:opacity-90"
        >
          <Plus className="h-4 w-4" /> New Appointment
        </button>
      </div>

      {error && !showModal && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          {error}
        </div>
      )}

      <p className="text-xs text-secondary-500">
        Saved in this workspace only. Contacts are not emailed and nothing is added to an external calendar.
      </p>

      <div className="grid grid-cols-3 gap-4">
        <GlassPanel glow>
          <p className="text-secondary-400 text-sm mb-2">Today</p>
          <p className="text-2xl font-bold text-white">{stats.today}</p>
        </GlassPanel>
        <GlassPanel glow>
          <p className="text-secondary-400 text-sm mb-2">Confirmed</p>
          <p className="text-2xl font-bold text-white">{stats.confirmed}</p>
        </GlassPanel>
        <GlassPanel glow>
          <p className="text-secondary-400 text-sm mb-2">Upcoming</p>
          <p className="text-2xl font-bold text-white">{stats.upcoming}</p>
        </GlassPanel>
      </div>

      <div className="space-y-6">
        {grouped.length === 0 && (
          <div className="rounded-2xl border border-dashed border-surface-border p-10 text-center text-secondary-500 text-sm">
            {isLoading ? 'Loading…' : 'No upcoming appointments. Schedule one to get started.'}
          </div>
        )}
        {grouped.map(([dateKey, items]) => (
          <div key={dateKey}>
            <p className="text-sm font-semibold text-secondary-400 mb-2">{dayLabel(items[0].startTime)}</p>
            <div className="space-y-2">{items.map((appt) => row(appt, false))}</div>
          </div>
        ))}
        {history.length > 0 && (
          <div>
            <p className="text-sm font-semibold text-secondary-400 mb-2">Past, completed and cancelled</p>
            <div className="space-y-2">{history.map((appt) => row(appt, true))}</div>
          </div>
        )}
      </div>

      {showModal && <NewAppointmentModal onClose={() => setShowModal(false)} />}
    </div>
  );
};

export default Appointments;
