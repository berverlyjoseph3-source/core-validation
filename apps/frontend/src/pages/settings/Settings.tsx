import React, { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { useAuthStore } from '../../store/auth.store';

const field = 'w-full rounded-lg border border-surface-border bg-surface-raised px-3 py-2 text-sm text-white disabled:opacity-60';
const button = 'rounded-xl bg-brand-gradient px-4 py-2 text-sm font-medium text-white disabled:opacity-40';
type Message = { ok: boolean; text: string } | null;

const Note: React.FC<{ message: Message }> = ({ message }) =>
  message && (
    <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-emerald-300' : 'text-red-300'}`}>
      {message.text}
    </p>
  );

export const Settings: React.FC = () => {
  const { user, updateProfile, changePassword, signOutOtherDevices } = useAuthStore();
  const [name, setName] = useState(user?.name ?? '');
  const [security, setSecurity] = useState<{ hasPassword: boolean; emailVerified: boolean } | null>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState<'profile' | 'password' | 'sessions' | null>(null);
  const [profileMessage, setProfileMessage] = useState<Message>(null);
  const [passwordMessage, setPasswordMessage] = useState<Message>(null);
  const [sessionMessage, setSessionMessage] = useState<Message>(null);

  useEffect(() => {
    let live = true;
    apiClient
      .get<{ hasPassword: boolean; emailVerified: boolean }>('/api/user/security')
      .then((res) => live && res.data && setSecurity(res.data))
      .catch(() => live && setPasswordMessage({ ok: false, text: 'Could not load your security settings. Reload to try again.' }));
    return () => {
      live = false;
    };
  }, []);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('profile');
    setProfileMessage(null);
    const result = await updateProfile({ name: name.trim() });
    setProfileMessage(result.success ? { ok: true, text: 'Name saved.' } : { ok: false, text: result.error || 'Could not save' });
    setBusy(null);
  };

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== confirm) return setPasswordMessage({ ok: false, text: 'The new passwords do not match.' });
    setBusy('password');
    setPasswordMessage(null);
    const result = await changePassword(current, next);
    // What was typed is kept when it fails.
    if (result.success) {
      setCurrent('');
      setNext('');
      setConfirm('');
      setPasswordMessage({ ok: true, text: 'Password changed. Your other devices have been signed out.' });
    } else setPasswordMessage({ ok: false, text: result.error || 'Could not change the password' });
    setBusy(null);
  };

  const signOutOthers = async () => {
    setBusy('sessions');
    setSessionMessage(null);
    const result = await signOutOtherDevices();
    setSessionMessage(result.success ? { ok: true, text: 'Other devices have been signed out.' } : { ok: false, text: result.error || 'Could not sign them out' });
    setBusy(null);
  };

  const card = 'space-y-3 rounded-2xl border border-surface-border bg-surface-card p-5';

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-2xl font-bold text-white">Settings</h1>

      <form onSubmit={saveProfile} className={card}>
        <h2 className="font-semibold text-white">Profile</h2>
        <label className="block text-sm text-secondary-400">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required className={field} />
        </label>
        <label className="block text-sm text-secondary-400">
          Email
          <input value={user?.email ?? ''} disabled className={field} />
        </label>
        {security && <p className="text-xs text-secondary-500">{security.emailVerified ? 'Email verified.' : 'Email not verified yet.'}</p>}
        <Note message={profileMessage} />
        <button type="submit" disabled={busy !== null || !name.trim()} className={button}>Save name</button>
      </form>

      <form onSubmit={savePassword} className={card}>
        <h2 className="font-semibold text-white">Password</h2>
        {security && !security.hasPassword ? (
          <p className="text-sm text-secondary-400">You sign in with an outside provider, so there is no password to change here.</p>
        ) : (
          <>
            {([
              ['Current password', current, setCurrent, 'current-password'],
              ['New password', next, setNext, 'new-password'],
              ['Confirm new password', confirm, setConfirm, 'new-password'],
            ] as const).map(([label, value, set, auto]) => (
              <label key={label} className="block text-sm text-secondary-400">
                {label}
                <input type="password" autoComplete={auto} value={value} onChange={(e) => set(e.target.value)} required className={field} />
              </label>
            ))}
            <p className="text-xs text-secondary-500">At least 8 characters with a capital letter, a small letter, a number and a symbol.</p>
          </>
        )}
        <Note message={passwordMessage} />
        {security?.hasPassword !== false && (
          <button type="submit" disabled={busy !== null} className={button}>Change password</button>
        )}
      </form>

      <div className={card}>
        <h2 className="font-semibold text-white">Devices</h2>
        <p className="text-sm text-secondary-400">Sign out everywhere else, for example after using a shared computer.</p>
        <Note message={sessionMessage} />
        <button type="button" onClick={signOutOthers} disabled={busy !== null} className={button}>Sign out other devices</button>
      </div>
    </div>
  );
};

export default Settings;
