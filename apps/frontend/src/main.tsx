import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import './store/session-reset';
import './index.css';

// Beverly Technologies platform defaults to the dark theme unless the
// user has explicitly chosen light mode before. localStorage can throw
// in some sandboxed/embedded browser contexts, so this is guarded rather
// than allowed to crash the whole app before anything renders.
try {
  const savedTheme = localStorage.getItem('theme');
  document.documentElement.classList.toggle('dark', savedTheme !== 'light');
} catch (err) {
  console.warn('Unable to read theme preference from localStorage:', err);
  document.documentElement.classList.add('dark');
}

// Enable React StrictMode for development
const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element not found');
}

// Performance monitoring in development
if (import.meta.env.DEV) {
  const reportWebVitals = async () => {
    const { onCLS, onFID, onLCP, onFCP, onTTFB } = await import('web-vitals');
    onCLS(console.log);
    onFID(console.log);
    onLCP(console.log);
    onFCP(console.log);
    onTTFB(console.log);
  };
  reportWebVitals();
}

// Render the app
ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
