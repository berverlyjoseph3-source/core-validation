import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';

// Pages are loaded on demand so the first screen stays small.
const LandingPage = lazy(() => import('./pages/landing/LandingPage'));
const StatusPage = lazy(() => import('./pages/status/Status'));

const PageLoader: React.FC = () => (
  <div
    role="status"
    aria-label="Loading page"
    className="min-h-screen flex items-center justify-center bg-secondary-50 dark:bg-secondary-900"
  >
    <div className="w-12 h-12 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
  </div>
);

// Core shell. Each recovered feature adds its own routes here.
export const App: React.FC = () => (
  <BrowserRouter>
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/status" element={<StatusPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  </BrowserRouter>
);

export default App;
