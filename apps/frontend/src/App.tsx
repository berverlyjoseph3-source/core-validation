import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/auth.store';
import { PageLoader } from './components/common/PageLoader';
import { ProtectedRoute, PublicRoute } from './components/common/ProtectedRoute';
import { Layout } from './components/common/Layout';

// Pages are loaded on demand so the first screen stays small.
const LandingPage = lazy(() => import('./pages/landing/LandingPage'));
const StatusPage = lazy(() => import('./pages/status/Status'));
const LoginPage = lazy(() => import('./pages/auth/Login'));
const RegisterPage = lazy(() => import('./pages/auth/Register'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPassword'));
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPassword'));
const OAuthCallbackPage = lazy(() => import('./pages/auth/OAuthCallback'));
const DashboardPage = lazy(() => import('./pages/dashboard/Dashboard'));
const TeamPage = lazy(() => import('./pages/team/Team'));
const AcceptInvitationPage = lazy(() => import('./pages/team/AcceptInvitation'));
const VerifyEmailPage = lazy(() => import('./pages/auth/VerifyEmail'));
const CrmPage = lazy(() => import('./pages/crm/CRM'));
const LeadsPage = lazy(() => import('./pages/leads/Leads'));
const MessagesPage = lazy(() => import('./pages/messages/Messages'));
const AppointmentsPage = lazy(() => import('./pages/appointments/Appointments'));
const BillingPage = lazy(() => import('./pages/billing/Billing'));
const SettingsPage = lazy(() => import('./pages/settings/Settings'));
const ReportsPage = lazy(() => import('./pages/reports/Reports'));
const AnalyticsPage = lazy(() => import('./pages/analytics/Analytics'));

// Core shell. Each recovered feature adds its own routes here.
export const App: React.FC = () => {
  const { loadUser, isAuthenticated } = useAuthStore();

  // Restore the session on first load if a token is stored.
  useEffect(() => {
    if (!isAuthenticated) {
      loadUser();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/status" element={<StatusPage />} />

          <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
          <Route path="/register" element={<PublicRoute><RegisterPage /></PublicRoute>} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/auth/callback" element={<OAuthCallbackPage />} />

          <Route path="/dashboard" element={<ProtectedRoute><Layout><DashboardPage /></Layout></ProtectedRoute>} />
          <Route path="/team" element={<ProtectedRoute><Layout><TeamPage /></Layout></ProtectedRoute>} />
          <Route path="/crm" element={<ProtectedRoute><Layout><CrmPage /></Layout></ProtectedRoute>} />
          <Route path="/leads" element={<ProtectedRoute><Layout><LeadsPage /></Layout></ProtectedRoute>} />
          <Route path="/messages" element={<ProtectedRoute><Layout><MessagesPage /></Layout></ProtectedRoute>} />
          <Route path="/appointments" element={<ProtectedRoute><Layout><AppointmentsPage /></Layout></ProtectedRoute>} />
          <Route path="/billing" element={<ProtectedRoute><Layout><BillingPage /></Layout></ProtectedRoute>} />
          <Route path="/settings" element={<ProtectedRoute><Layout><SettingsPage /></Layout></ProtectedRoute>} />
          <Route path="/dashboards" element={<ProtectedRoute><Layout><ReportsPage /></Layout></ProtectedRoute>} />
          <Route path="/analytics" element={<ProtectedRoute><Layout><AnalyticsPage /></Layout></ProtectedRoute>} />
          <Route path="/invitations/accept" element={<ProtectedRoute><AcceptInvitationPage /></ProtectedRoute>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
};

export default App;
