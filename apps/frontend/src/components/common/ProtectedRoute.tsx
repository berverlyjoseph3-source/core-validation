import React, { useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../../store/auth.store';
import { PageLoader } from './PageLoader';

interface ProtectedRouteProps {
  children: React.ReactNode;
  adminOnly?: boolean;
  requiredPlan?: string | string[];
}

// Only lets signed-in users through. Everyone else is sent to /login and
// returned to the page they asked for after signing in.
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, adminOnly = false, requiredPlan }) => {
  const { isAuthenticated, isLoading, user, loadUser } = useAuthStore();

  useEffect(() => {
    if (!isAuthenticated && !isLoading) {
      loadUser();
    }
  }, [isAuthenticated, isLoading, loadUser]);

  if (isLoading) {
    return <PageLoader />;
  }

  if (!isAuthenticated) {
    sessionStorage.setItem('return_to', window.location.pathname);
    return <Navigate to="/login" replace />;
  }

  if (adminOnly && user?.role !== 'ADMIN') {
    return <Navigate to="/dashboard" replace />;
  }

  if (requiredPlan) {
    const plans = Array.isArray(requiredPlan) ? requiredPlan : [requiredPlan];
    if (!plans.includes(user?.planId || 'FREE')) {
      return <Navigate to="/billing" replace />;
    }
  }

  return <>{children}</>;
};

interface PublicRouteProps {
  children: React.ReactNode;
}

// Pages like /login that signed-in users should not see again.
export const PublicRoute: React.FC<PublicRouteProps> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuthStore();

  if (isLoading) {
    return <PageLoader />;
  }

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};
