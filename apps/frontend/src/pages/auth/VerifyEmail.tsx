import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, MailCheck } from 'lucide-react';
import { apiClient } from '../../api/client';
import { useAuthStore } from '../../store/auth.store';

type Step = 'ready' | 'working' | 'done' | 'failed';

// Opened from the link in the verification email: /verify-email?token=...
// Opening the link changes nothing. The address is only verified when the person presses the button,
// so mail scanners that open every link in an email cannot use the token up before the person sees it.
const VerifyEmailPage: React.FC = () => {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [step, setStep] = useState<Step>('ready');
  const [message, setMessage] = useState('');

  const confirm = async () => {
    setStep('working');
    try {
      await apiClient.post('/api/auth/verify-email', { token });
      setStep('done');
    } catch (err) {
      const reason = typeof err === 'object' && err !== null && 'message' in err ? String((err as { message?: unknown }).message) : '';
      setMessage(reason || 'We could not verify your email address.');
      setStep('failed');
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-secondary-50 dark:bg-secondary-900 p-6">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-secondary-800 p-8 shadow-lg space-y-5 text-center">
        <h1 className="text-2xl font-bold text-secondary-900 dark:text-white">Verify your email</h1>

        {!token && (
          <p role="alert" className="flex items-center justify-center gap-2 text-sm text-red-600">
            <AlertCircle className="h-4 w-4 shrink-0" /> This link is incomplete. Open the link from your email again, or request a new one after signing in.
          </p>
        )}

        {token && (step === 'ready' || step === 'working') && (
          <>
            <p className="text-secondary-600 dark:text-secondary-300 flex items-center justify-center gap-2">
              <MailCheck className="h-5 w-5" /> Press the button to confirm that this is your email address.
            </p>
            <button
              onClick={confirm}
              disabled={step === 'working'}
              className="w-full py-3 rounded-xl bg-primary-600 text-white font-medium hover:bg-primary-700 disabled:opacity-50"
            >
              {step === 'working' ? 'Verifying…' : 'Confirm my email'}
            </button>
          </>
        )}

        {step === 'done' && (
          <div role="status" className="space-y-4">
            <p className="flex items-center justify-center gap-2 text-green-600">
              <CheckCircle2 className="h-5 w-5" /> Your email address is verified.
            </p>
            <Link to={isAuthenticated ? '/dashboard' : '/login'} className="inline-block text-primary-600 hover:underline">
              {isAuthenticated ? 'Continue to your account' : 'Sign in'}
            </Link>
          </div>
        )}

        {step === 'failed' && (
          <div className="space-y-4">
            <p role="alert" className="flex items-center justify-center gap-2 text-sm text-red-600">
              <AlertCircle className="h-4 w-4 shrink-0" /> {message}
            </p>
            <p className="text-sm text-secondary-500">
              Links work once and expire after 7 days. Sign in and request a new verification email from your account.
            </p>
            <Link to="/login" className="inline-block text-primary-600 hover:underline">Go to sign in</Link>
          </div>
        )}
      </div>
    </main>
  );
};

export default VerifyEmailPage;
