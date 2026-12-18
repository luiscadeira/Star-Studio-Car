import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    // Unregister any stale dev Service Worker so layout updates appear immediately
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        for (const registration of registrations) {
          void registration.unregister();
        }
      })
      .catch(() => {});
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) => {
          for (const key of keys) {
            if (key.includes('workbox') || key.includes('precache')) {
              void caches.delete(key);
            }
          }
        })
        .catch(() => {});
    }
  } else {
    // Register production Service Worker reliably with immediate update checks
    const register = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', type: 'classic', updateViaCache: 'none' })
        .then((reg) => {
          void reg.update().catch(() => {});
        })
        .catch(() => {
          // Ignore registration errors inside restricted preview sandboxes
        });
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
    }
  }
}

createRoot(document.getElementById('root')!).render(<App />);
