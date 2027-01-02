import React from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../store/auth.store';

// Only what works today is described here. Prices mirror apps/api/src/billing/plans.ts.
const FEATURES = [
  ['Leads and CRM', 'Track leads, turn them into contacts and follow each deal to won or lost.'],
  ['Appointments', 'Book meetings and calls, then confirm, complete or cancel them.'],
  ['Conversation log', 'Keep notes of conversations with each contact in one place.'],
  ['Team workspaces', 'Invite teammates with roles. Each workspace sees only its own data.'],
  ['Reports and analytics', 'See your pipeline and activity over 7, 30 or 90 days, and export to CSV.'],
  ['Account security', 'Email verification, password reset and sign-out of other devices.'],
] as const;

const PLANS = [
  ['Free', '$0', '1 team seat'],
  ['Starter', '$39', '3 team seats'],
  ['Professional', '$129', '10 team seats'],
  ['Enterprise', '$599', '100 team seats'],
] as const;

const primary = 'rounded-xl bg-brand-gradient px-5 py-3 text-sm font-semibold text-white';
const card = 'rounded-2xl border border-surface-border bg-surface-card p-5';
const navLink = 'text-sm text-secondary-300 hover:text-white';

export const LandingPage: React.FC = () => {
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  const start = signedIn ? ['/dashboard', 'Open dashboard'] : ['/register', 'Create a free account'];

  return (
    <div className="dark min-h-screen bg-[#0b0e1f] text-white">
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4">
        <span className="text-lg font-bold">Upcaters</span>
        <nav className="flex items-center gap-4">
          <a href="#features" className={`${navLink} hidden sm:inline`}>Features</a>
          <a href="#pricing" className={`${navLink} hidden sm:inline`}>Pricing</a>
          {signedIn ? <Link to="/dashboard" className={navLink}>Dashboard</Link> : <Link to="/login" className={navLink}>Sign in</Link>}
        </nav>
      </header>

      <main className="mx-auto max-w-5xl px-5">
        <section className="py-16 text-center sm:py-24">
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-6xl">
            Your leads, clients and meetings in one place
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-secondary-300">
            A shared workspace for small teams to follow up leads, manage deals and keep appointments.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to={start[0]} className={primary}>{start[1]}</Link>
            <a href="#features" className="rounded-xl border border-surface-border px-5 py-3 text-sm font-semibold">See what it does</a>
          </div>
        </section>

        <section id="features" className="py-10">
          <h2 className="mb-6 text-center text-2xl font-bold">What you get</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(([title, text]) => (
              <div key={title} className={card}>
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-2 text-sm text-secondary-400">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="pricing" className="py-10">
          <h2 className="mb-6 text-center text-2xl font-bold">Pricing</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PLANS.map(([name, price, seats]) => (
              <div key={name} className={card}>
                <h3 className="font-semibold">{name}</h3>
                <p className="my-2 text-3xl font-bold">{price}<span className="text-sm text-secondary-500"> / month</span></p>
                <p className="text-sm text-secondary-400">{seats}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-center text-sm text-secondary-400">
            Prices in US dollars. Yearly payment saves 20%. Payments do not renew by themselves.
          </p>
        </section>

        <section className="py-16 text-center">
          <h2 className="text-2xl font-bold">Start with a free account</h2>
          <Link to={start[0]} className={`${primary} mt-6 inline-block`}>{signedIn ? 'Open dashboard' : 'Get started'}</Link>
        </section>
      </main>

      <footer className="border-t border-surface-border px-5 py-6 text-center text-sm text-secondary-500">
        © {new Date().getFullYear()} Beverly Technologies
      </footer>
    </div>
  );
};

export default LandingPage;
