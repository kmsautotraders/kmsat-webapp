/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useState } from 'react';
import { CustomerView } from './components/CustomerView';
import { HomeView } from './components/HomeView';
import { LoginView } from './components/LoginView';
import { MechanicView } from './components/MechanicView';
import { OwnerView } from './components/OwnerView';
import { OfflineIndicator, PWAInstallAutoPopup } from './components/PWAInstallButton';
import { SetupCodeView } from './components/SetupCodeView';
import type { AppScreen, UserSession } from './types';

export const PRIVATE_OWNER_LOGIN_PATH = '/kms-owner-access';
export const OWNER_DASHBOARD_PATH = '/owner-dashboard';

function normalizePathname(pathname: string): string {
  const cleaned = pathname.replace(/\/+$/, '');
  return cleaned || '/';
}

function getInitialPortalState(): {
  screen: AppScreen;
  customerTab: 'catalog' | 'ledger';
  customerCode: string;
  mechanicUser: string;
} {
  if (typeof window === 'undefined') {
    return { screen: 'home', customerTab: 'catalog', customerCode: '', mechanicUser: '' };
  }

  const pathname = normalizePathname(window.location.pathname);
  if (pathname === PRIVATE_OWNER_LOGIN_PATH) {
    return { screen: 'login-owner', customerTab: 'catalog', customerCode: '', mechanicUser: '' };
  }

  if (pathname === OWNER_DASHBOARD_PATH) {
    // Unauthenticated or URL-tampered direct visits to /owner-dashboard are redirected to homepage.
    window.history.replaceState({}, '', '/');
    return { screen: 'home', customerTab: 'catalog', customerCode: '', mechanicUser: '' };
  }

  if (pathname === '/setup-code') {
    return { screen: 'setup-code', customerTab: 'catalog', customerCode: '', mechanicUser: '' };
  }

  const params = new URLSearchParams(window.location.search);
  const portal = (params.get('portal') || '').trim().toLowerCase();
  const tab = (params.get('tab') || '').trim().toLowerCase();
  const cid = (params.get('cid') || '').trim().toUpperCase().slice(0, 40);
  const user = (params.get('user') || '').trim().slice(0, 40);

  if (portal === 'customer') {
    return {
      screen: 'customer',
      customerTab: tab === 'ledger' ? 'ledger' : 'catalog',
      customerCode: cid,
      mechanicUser: '',
    };
  }
  if (portal === 'mechanic') {
    return { screen: 'login-mechanic', customerTab: 'catalog', customerCode: '', mechanicUser: user };
  }
  return { screen: 'home', customerTab: 'catalog', customerCode: '', mechanicUser: '' };
}

export default function App() {
  const [initialPortal] = useState(getInitialPortalState);
  const [screen, setScreen] = useState<AppScreen>(initialPortal.screen);
  const [session, setSession] = useState<UserSession | null>(null);
  const [ownerVerified, setOwnerVerified] = useState(false);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

  // Ensure stale demo/cached product storage does not persist across published releases
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const staleKeyPattern = /(kms.*product|demo.*product|dummy.*product|product.*cache|catalog.*cache)/i;
      for (const storage of [window.localStorage, window.sessionStorage]) {
        const keysToRemove: string[] = [];
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k && staleKeyPattern.test(k)) {
            keysToRemove.push(k);
          }
        }
        for (const k of keysToRemove) {
          storage.removeItem(k);
        }
      }
    } catch {
      // Ignore storage access restrictions
    }
    if ('caches' in window) {
      window.caches
        .keys()
        .then((names) =>
          Promise.all(
            names
              .filter(
                (name) =>
                  !/workbox-precache/i.test(name) &&
                  /(kms.*product|demo.*product|api.*cache|product.*cache)/i.test(name)
              )
              .map((name) => window.caches.delete(name))
          )
        )
        .catch(() => {
          // Ignore Cache Storage restrictions
        });
    }
  }, []);

  const verifyOwnerWithBackend = useCallback(async (token: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/auth/verify-owner', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) return false;
      if (res.status === 404) {
        const fallbackRes = await fetch('/api/owner/dashboard', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (!fallbackRes.ok) return false;
        const fallbackCt = (fallbackRes.headers.get('content-type') || '').toLowerCase();
        if (!fallbackCt.includes('application/json')) return false;
        const fallbackData = (await fallbackRes.json()) as { ok?: boolean };
        return Boolean(fallbackData.ok);
      }
      if (!res.ok) return false;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('application/json')) return false;
      const data = (await res.json()) as {
        ok?: boolean;
        authorized?: boolean;
        user?: { role?: string };
      };
      return Boolean(data.ok && data.authorized && data.user?.role === 'OWNER');
    } catch {
      return false;
    }
  }, []);

  const goHome = useCallback(() => {
    setScreen('home');
    if (typeof window !== 'undefined') {
      if (window.location.pathname !== '/' || window.location.search) {
        window.history.replaceState({}, '', '/');
      }
    }
  }, []);

  const handleLogout = useCallback(() => {
    const activeToken = session?.token;
    if (activeToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${activeToken}` },
      }).catch(() => {
        // Best-effort token revocation on backend
      });
    }
    setSession(null);
    setOwnerVerified(false);
    goHome();
  }, [session?.token, goHome]);

  // Verify Owner authorization with backend whenever Owner Dashboard is active
  useEffect(() => {
    let active = true;
    const isOwnerScreen = screen === 'owner';
    const isOwnerPath =
      typeof window !== 'undefined' &&
      normalizePathname(window.location.pathname) === OWNER_DASHBOARD_PATH;

    if (!isOwnerScreen && !isOwnerPath) {
      return;
    }

    if (!session || session.role !== 'OWNER' || !ownerVerified) {
      handleLogout();
      return;
    }

    verifyOwnerWithBackend(session.token).then((valid) => {
      if (!active) return;
      if (!valid) {
        handleLogout();
      }
    });

    return () => {
      active = false;
    };
  }, [screen, session, ownerVerified, verifyOwnerWithBackend, handleLogout]);

  // Keep browser navigation (Back/Forward/manual URL changes) synchronized and enforce Owner route guard
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const pathname = normalizePathname(window.location.pathname);
      if (pathname === PRIVATE_OWNER_LOGIN_PATH) {
        if (session?.role === 'OWNER' && ownerVerified) {
          window.history.replaceState({}, '', OWNER_DASHBOARD_PATH);
          setScreen('owner');
        } else {
          setScreen('login-owner');
        }
        return;
      }
      if (pathname === OWNER_DASHBOARD_PATH) {
        if (session?.role === 'OWNER' && ownerVerified) {
          setScreen('owner');
        } else {
          window.history.replaceState({}, '', '/');
          setScreen('home');
        }
        return;
      }
      const next = getInitialPortalState();
      setScreen(next.screen);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [session, ownerVerified]);

  async function handleAuthenticated(nextSession: UserSession) {
    if (nextSession.role === 'OWNER') {
      const verified = await verifyOwnerWithBackend(nextSession.token);
      if (!verified) {
        setSession(null);
        setOwnerVerified(false);
        return;
      }
      setSession(nextSession);
      setOwnerVerified(true);
      setScreen('owner');
      if (typeof window !== 'undefined') {
        window.history.pushState({}, '', OWNER_DASHBOARD_PATH);
      }
      return;
    }

    setOwnerVerified(false);
    setSession(nextSession);
    setScreen('mechanic');
  }

  let viewContent = (
    <HomeView
      isDark={isDark}
      onToggleTheme={() => setIsDark((d) => !d)}
      onCustomerClick={() => setScreen('customer')}
      onMechanicLoginClick={() => setScreen('login-mechanic')}
    />
  );

  if (screen === 'customer') {
    viewContent = (
      <CustomerView
        onBack={goHome}
        initialTab={initialPortal.customerTab}
        initialCustomerCode={initialPortal.customerCode}
      />
    );
  } else if (screen === 'login-mechanic') {
    viewContent = (
      <LoginView
        expectedRole="MECHANIC"
        initialUsername={initialPortal.mechanicUser}
        onBack={goHome}
        onAuthenticated={handleAuthenticated}
      />
    );
  } else if (screen === 'login-owner') {
    viewContent = (
      <LoginView
        expectedRole="OWNER"
        onBack={goHome}
        onAuthenticated={handleAuthenticated}
      />
    );
  } else if (screen === 'mechanic' && session && session.role === 'MECHANIC') {
    viewContent = <MechanicView session={session} onLogout={handleLogout} />;
  } else if (screen === 'owner' && session && session.role === 'OWNER' && ownerVerified) {
    viewContent = <OwnerView session={session} onLogout={handleLogout} />;
  } else if (screen === 'setup-code') {
    viewContent = (
      <SetupCodeView
        ownerToken={session?.role === 'OWNER' && ownerVerified ? session.token : undefined}
        onBack={goHome}
      />
    );
  }

  return (
    <>
      {viewContent}
      <PWAInstallAutoPopup disabled={screen === 'setup-code'} />
      <OfflineIndicator />
    </>
  );
}
