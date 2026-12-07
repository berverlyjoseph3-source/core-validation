import React from 'react';

// Full-screen spinner shown while a lazy page or the signed-in user is loading.
export const PageLoader: React.FC = () => (
  <div
    role="status"
    aria-label="Loading page"
    className="min-h-screen flex items-center justify-center bg-secondary-50 dark:bg-secondary-900"
  >
    <div className="w-12 h-12 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
  </div>
);

export default PageLoader;
