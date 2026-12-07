import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider } from '@/lib/auth';
import App from './App';
import './styles.css';

// After an update, a tab that was already open may ask for a page file that no longer exists:
// reload once to get the new version.
window.addEventListener('vite:preloadError', (e) => {
  const last = Number(sessionStorage.getItem('shalom.reloaded') || 0);
  if (window.location.pathname === '/login' || Date.now() - last < 30_000) return;
  e.preventDefault();
  sessionStorage.setItem('shalom.reloaded', String(Date.now()));
  window.location.reload();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
        <Toaster richColors position="bottom-right" />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
