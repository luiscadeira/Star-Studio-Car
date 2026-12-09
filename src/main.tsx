import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Register Service Worker reliably even if `load` already fired or HMR is disabled
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const register = () => {
    const swUrl = import.meta.env.DEV ? '/dev-sw.js?dev-sw' : '/sw.js';
    navigator.serviceWorker
      .register(swUrl, { scope: '/', type: 'classic', updateViaCache: 'none' })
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

createRoot(document.getElementById('root')!).render(<App />);
