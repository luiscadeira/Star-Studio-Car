import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function detectInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function detectIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  return (
    /iphone|ipad|ipod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1)
  );
}

function detectInAppBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  return /\b(FBAN|FBAV|Instagram|WhatsApp|Line|MicroMessenger|wv)\b/i.test(ua);
}

function detectDevPreviewHost(): boolean {
  if (typeof window === 'undefined') return false;
  return /^ais-(dev|pre)-/i.test(window.location.hostname);
}

// Singleton capture so `beforeinstallprompt` is never missed before React mounts
// and stays synced across sidebar, mobile header, and settings buttons.
let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let sharedIsInstalled = detectStandalone();
let listenersAttached = false;
const subscribers = new Set<() => void>();

function notifySubscribers() {
  subscribers.forEach((cb) => cb());
}

function attachGlobalListeners() {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedDeferredPrompt = e as BeforeInstallPromptEvent;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    sharedIsInstalled = true;
    sharedDeferredPrompt = null;
    notifySubscribers();
  });

  const mediaQuery = window.matchMedia('(display-mode: standalone)');
  mediaQuery.addEventListener?.('change', (e: MediaQueryListEvent) => {
    if (e.matches) {
      sharedIsInstalled = true;
      sharedDeferredPrompt = null;
      notifySubscribers();
    }
  });
}

attachGlobalListeners();

export function usePWAInstall() {
  const [, forceUpdate] = useState(0);

  useEffect(() => {
    attachGlobalListeners();
    const onChange = () => forceUpdate((n) => n + 1);
    subscribers.add(onChange);
    // Sync immediately in case state changed before effect ran
    sharedIsInstalled = sharedIsInstalled || detectStandalone();
    return () => {
      subscribers.delete(onChange);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!sharedDeferredPrompt) return false;
    try {
      const promptEvent = sharedDeferredPrompt;
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      sharedDeferredPrompt = null;
      if (outcome === 'accepted') {
        sharedIsInstalled = true;
        notifySubscribers();
        return true;
      }
      notifySubscribers();
      return false;
    } catch {
      sharedDeferredPrompt = null;
      notifySubscribers();
      return false;
    }
  };

  const isIOS = detectIOS();
  const isAndroid =
    typeof window !== 'undefined' && /android/i.test(window.navigator.userAgent);

  return {
    isInstallable: Boolean(sharedDeferredPrompt),
    isInstalled: sharedIsInstalled,
    isIOS,
    isAndroid,
    isInIframe: detectInIframe(),
    isInAppBrowser: detectInAppBrowser(),
    isDevPreviewHost: detectDevPreviewHost(),
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  return isOnline;
}
