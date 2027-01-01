import { useWorkspacePlan } from '../../store/plan.store';
import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/auth.store';

// Temporary landing place after sign-in. The real dashboard replaces this
// when that feature is recovered; until then it proves that login works.
const AccountPage: React.FC = () => {
  const { user, logout } = useAuthStore();
  const plan = useWorkspacePlan();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <main className="min-h-screen bg-secondary-50 dark:bg-secondary-900 p-8 text-secondary-900 dark:text-white">
      <h1 className="text-2xl font-bold mb-4">Welcome{user?.name ? `, ${user.name}` : ''}</h1>
      <dl className="space-y-1 mb-6">
        <div><dt className="inline font-semibold">Email: </dt><dd className="inline">{user?.email}</dd></div>
        <div><dt className="inline font-semibold">Plan: </dt><dd className="inline">{plan ?? '…'}</dd></div>
        <div><dt className="inline font-semibold">Role: </dt><dd className="inline">{user?.role}</dd></div>
      </dl>
      <p className="mb-6 flex gap-4">
        <Link to="/team" className="text-primary-600 hover:underline">Manage your team</Link>
        <Link to="/crm" className="text-primary-600 hover:underline">CRM</Link>
        <Link to="/leads" className="text-primary-600 hover:underline">Leads</Link>
        <Link to="/messages" className="text-primary-600 hover:underline">Messages</Link>
        <Link to="/appointments" className="text-primary-600 hover:underline">Appointments</Link>
        <Link to="/billing" className="text-primary-600 hover:underline">Billing</Link>
        <Link to="/settings" className="text-primary-600 hover:underline">Settings</Link>
        <Link to="/dashboards" className="text-primary-600 hover:underline">Reports</Link>
        <Link to="/analytics" className="text-primary-600 hover:underline">Analytics</Link>
      </p>
      <button
        type="button"
        onClick={handleLogout}
        className="px-4 py-2 rounded-lg bg-primary-600 text-white hover:bg-primary-700"
      >
        Sign out
      </button>
    </main>
  );
};

export default AccountPage;
