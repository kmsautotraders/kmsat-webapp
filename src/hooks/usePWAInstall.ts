import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type PWADeviceType = 'android' | 'iphone' | 'ipad' | 'desktop';

const PWA_INSTALLED_KEY = 'kms_pwa_installed_v1';
const PWA_MAYBE_LATER_AT_KEY = 'kms_pwa_maybe_later_at_v1';
const PWA_DISMISS_SESSION_KEY = 'kms_pwa_dismissed_session_v1';
const MAYBE_LATER_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith('android-app://')
  );
}

function readInstalledFlag(): boolean {
  if (typeof window === 'undefined') return false;
  if (detectStandalone()) return true;
  try {
    return window.localStorage.getItem(PWA_INSTALLED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeInstalledFlag(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PWA_INSTALLED_KEY, '1');
  } catch {
    // Ignore storage restrictions
  }
}

function readMaybeLaterActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.sessionStorage.getItem(PWA_DISMISS_SESSION_KEY) === '1') {
      return true;
    }
    const raw = window.localStorage.getItem(PWA_MAYBE_LATER_AT_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || ts <= 0) return false;
    return Date.now() - ts < MAYBE_LATER_COOLDOWN_MS;
  } catch {
    return false;
  }
}

function writeMaybeLaterFlag(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(PWA_DISMISS_SESSION_KEY, '1');
    window.localStorage.setItem(PWA_MAYBE_LATER_AT_KEY, String(Date.now()));
  } catch {
    // Ignore storage restrictions
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandalone());
  const [isInstalled, setIsInstalled] = useState<boolean>(() => readInstalledFlag());
  const [isDismissedRecently, setIsDismissedRecently] = useState<boolean>(() =>
    readMaybeLaterActive()
  );
  const [deviceType, setDeviceType] = useState<PWADeviceType>('desktop');
  const [isInAppBrowser, setIsInAppBrowser] = useState(false);
  const [isIOSSafari, setIsIOSSafari] = useState(false);

  useEffect(() => {
    const standaloneNow = detectStandalone();
    setIsStandalone(standaloneNow);
    if (standaloneNow) {
      writeInstalledFlag();
      setIsInstalled(true);
    }

    const ua = (window.navigator.userAgent || '').toLowerCase();
    const platform = (window.navigator.platform || '').toLowerCase();
    const maxTouch = window.navigator.maxTouchPoints || 0;

    const detectedIPhone = /iphone|ipod/.test(ua);
    const detectedIPad =
      /ipad/.test(ua) || ((/macintosh/.test(ua) || /mac/.test(platform)) && maxTouch > 1);
    const detectedAndroid = /android/.test(ua);

    const detectedDevice: PWADeviceType = detectedIPad
      ? 'ipad'
      : detectedIPhone
        ? 'iphone'
        : detectedAndroid
          ? 'android'
          : 'desktop';
    setDeviceType(detectedDevice);

    const inApp = /whatsapp|fban|fbav|instagram|line\/|; wv\)/i.test(ua);
    setIsInAppBrowser(inApp);

    const isIOSDevice = detectedIPhone || detectedIPad;
    const safariOnIOS =
      isIOSDevice &&
      /safari/.test(ua) &&
      !/crios|fxios|edgios|opios|duckduckgo|whatsapp|fban|fbav|instagram/.test(ua);
    setIsIOSSafari(safariOnIOS);

    // Query installed related apps where Chromium supports it
    const navWithApps = window.navigator as Navigator & {
      getInstalledRelatedApps?: () => Promise<Array<{ platform?: string; url?: string }>>;
    };
    if (typeof navWithApps.getInstalledRelatedApps === 'function') {
      navWithApps
        .getInstalledRelatedApps()
        .then((apps) => {
          if (Array.isArray(apps) && apps.length > 0) {
            writeInstalledFlag();
            setIsInstalled(true);
          }
        })
        .catch(() => {
          // Ignore unsupported platform check
        });
    }

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        writeInstalledFlag();
        setIsStandalone(true);
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleDisplayModeChange);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      writeInstalledFlag();
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      if (typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', handleDisplayModeChange);
      }
    };
  }, []);

  const markInstalled = useCallback(() => {
    writeInstalledFlag();
    setIsInstalled(true);
    setDeferredPrompt(null);
  }, []);

  const dismissAutoPrompt = useCallback(() => {
    writeMaybeLaterFlag();
    setIsDismissedRecently(true);
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      if (outcome === 'accepted') {
        writeInstalledFlag();
        setIsInstalled(true);
        return 'accepted';
      }
      writeMaybeLaterFlag();
      setIsDismissedRecently(true);
      return 'dismissed';
    } catch {
      setDeferredPrompt(null);
      return 'unavailable';
    }
  }, [deferredPrompt]);

  const isIOS = deviceType === 'iphone' || deviceType === 'ipad';
  const isAndroid = deviceType === 'android';
  const isAutoEligible =
    !isStandalone &&
    !isInstalled &&
    !isDismissedRecently &&
    ((isAndroid && Boolean(deferredPrompt)) || isIOS);

  return {
    deviceType,
    isInstallable: Boolean(deferredPrompt),
    isInstalled: isStandalone || isInstalled,
    isStandalone,
    isIOS,
    isIPhone: deviceType === 'iphone',
    isIPad: deviceType === 'ipad',
    isAndroid,
    isIOSSafari,
    isInAppBrowser,
    isAutoEligible,
    install,
    markInstalled,
    dismissAutoPrompt,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
