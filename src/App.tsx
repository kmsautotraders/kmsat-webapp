/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { CustomerView } from './components/CustomerView';
import { HomeView } from './components/HomeView';
import { LoginView } from './components/LoginView';
import { MechanicView } from './components/MechanicView';
import { OwnerView } from './components/OwnerView';
import { OfflineIndicator, PWAInstallAutoPopup } from './components/PWAInstallButton';
import { SetupCodeView } from './components/SetupCodeView';
import { UnsubscribePage } from './components/UnsubscribePage';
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
  unsubscribeToken: string;
  requestedOwnerDashboard: boolean;
} {
  if (typeof window === 'undefined') {
    return {
      screen: 'home',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: '',
      unsubscribeToken: '',
      requestedOwnerDashboard: false,
    };
  }

  const pathname = normalizePathname(window.location.pathname);
  if (pathname === PRIVATE_OWNER_LOGIN_PATH) {
    return {
      screen: 'login-owner',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: '',
      unsubscribeToken: '',
      requestedOwnerDashboard: false,
    };
  }

  if (pathname === OWNER_DASHBOARD_PATH) {
    return {
      screen: 'home',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: '',
      unsubscribeToken: '',
      requestedOwnerDashboard: true,
    };
  }

  const params = new URLSearchParams(window.location.search);
  const portal = (params.get('portal') || '').trim().toLowerCase();
  const tab = (params.get('tab') || '').trim().toLowerCase();
  const cid = (params.get('cid') || '').trim().toUpperCase().slice(0, 40);
  const user = (params.get('user') || '').trim().slice(0, 40);
  const unsubscribeToken = (params.get('token') || '').trim().slice(0, 128);

  if (pathname === '/unsubscribe') {
    return {
      screen: 'unsubscribe',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: '',
      unsubscribeToken,
      requestedOwnerDashboard: false,
    };
  }

  if (pathname === '/setup-code') {
    return {
      screen: 'setup-code',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: '',
      unsubscribeToken: '',
      requestedOwnerDashboard: false,
    };
  }

  if (portal === 'customer') {
    return {
      screen: 'customer',
      customerTab: tab === 'ledger' ? 'ledger' : 'catalog',
      customerCode: cid,
      mechanicUser: '',
      unsubscribeToken: '',
      requestedOwnerDashboard: false,
    };
  }
  if (portal === 'mechanic') {
    return {
      screen: 'login-mechanic',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: user,
      unsubscribeToken: '',
      requestedOwnerDashboard: false,
    };
  }
  return {
    screen: 'home',
    customerTab: 'catalog',
    customerCode: '',
    mechanicUser: '',
    unsubscribeToken: '',
    requestedOwnerDashboard: false,
  };
}

export default function App() {
  const [initialPortal] = useState(getInitialPortalState);
  const [screen, setScreen] = useState<AppScreen>(initialPortal.screen);
  const [session, setSession] = useState<UserSession | null>(null);
  const [ownerVerified, setOwnerVerified] = useState(false);
  const [sessionChecking, setSessionChecking] = useState(true);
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

  const lastVerifiedOwnerKeyRef = useRef<string | null>(null);
  const inflightVerifyOwnerRef = useRef<{ key: string; promise: Promise<boolean> } | null>(null);

  const verifyOwnerWithBackend = useCallback(async (csrfToken?: string, bearerToken?: string): Promise<boolean> => {
    const authKey = `${csrfToken || ''}|${bearerToken || ''}`;
    if (inflightVerifyOwnerRef.current && inflightVerifyOwnerRef.current.key === authKey) {
      return inflightVerifyOwnerRef.current.promise;
    }

    const promise = (async () => {
      try {
        const headers: Record<string, string> = {};
        if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
        if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
        const res = await fetch('/api/auth/verify-owner', {
          headers,
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (res.status === 401 || res.status === 403) return false;
        if (res.status === 404) {
          const fallbackRes = await fetch('/api/owner/dashboard?summaryOnly=1', {
            headers,
            credentials: 'same-origin',
            cache: 'no-store',
          });
          if (!fallbackRes.ok) return false;
          const fallbackCt = (fallbackRes.headers.get('content-type') || '').toLowerCase();
          if (!fallbackCt.includes('application/json')) return false;
          const fallbackData = (await fallbackRes.json()) as { ok?: boolean };
          const ok = Boolean(fallbackData.ok);
          if (ok) lastVerifiedOwnerKeyRef.current = authKey;
          return ok;
        }
        if (!res.ok) return false;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('application/json')) return false;
        const data = (await res.json()) as {
          ok?: boolean;
          authorized?: boolean;
          user?: { role?: string };
        };
        const ok = Boolean(data.ok && data.authorized && data.user?.role === 'OWNER');
        if (ok) lastVerifiedOwnerKeyRef.current = authKey;
        return ok;
      } catch {
        return false;
      }
    })();

    inflightVerifyOwnerRef.current = { key: authKey, promise };
    void promise.finally(() => {
      if (inflightVerifyOwnerRef.current?.promise === promise) {
        inflightVerifyOwnerRef.current = null;
      }
    });
    return promise;
  }, []);

  // Validate HttpOnly cookie session on initial page load / PWA launch / browser refresh
  useEffect(() => {
    let active = true;
    setSessionChecking(true);

    fetch('/api/auth/session', {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('application/json')) return null;
        return (await res.json()) as {
          ok?: boolean;
          authenticated?: boolean;
          csrfToken?: string;
          user?: {
            userId: string;
            username: string;
            fullName: string;
            role: 'OWNER' | 'MECHANIC' | 'CUSTOMER';
            customerCode?: string;
          } | null;
        };
      })
      .then(async (data) => {
        if (!active) return;
        const pathname = typeof window !== 'undefined' ? normalizePathname(window.location.pathname) : '/';

        if (!data || !data.ok || !data.authenticated || !data.user) {
          setSession(null);
          setOwnerVerified(false);
          if (pathname === OWNER_DASHBOARD_PATH && typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/');
            setScreen('home');
          }
          return;
        }

        const hydrated: UserSession = {
          csrfToken: data.csrfToken,
          userId: data.user.userId,
          username: data.user.username,
          fullName: data.user.fullName,
          role: data.user.role,
          customerCode: data.user.customerCode,
        };

        if (hydrated.role === 'OWNER') {
          const verified = await verifyOwnerWithBackend(hydrated.csrfToken);
          if (!active) return;
          if (!verified) {
            setSession(null);
            setOwnerVerified(false);
            if (pathname === OWNER_DASHBOARD_PATH && typeof window !== 'undefined') {
              window.history.replaceState({}, '', '/');
            }
            setScreen('home');
            return;
          }
          setSession(hydrated);
          setOwnerVerified(true);
          if (pathname !== '/setup-code' && pathname !== '/unsubscribe') {
            setScreen('owner');
            if (typeof window !== 'undefined' && pathname !== OWNER_DASHBOARD_PATH) {
              window.history.replaceState({}, '', OWNER_DASHBOARD_PATH);
            }
          }
          return;
        }

        if (hydrated.role === 'MECHANIC') {
          setOwnerVerified(false);
          setSession(hydrated);
          if (pathname === OWNER_DASHBOARD_PATH && typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/?portal=mechanic');
          }
          if (pathname !== '/setup-code' && pathname !== '/unsubscribe') {
            setScreen('mechanic');
          }
          return;
        }

        if (hydrated.role === 'CUSTOMER') {
          setOwnerVerified(false);
          setSession(hydrated);
          if (pathname === OWNER_DASHBOARD_PATH && typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/?portal=customer');
          }
          if (pathname !== '/setup-code' && pathname !== '/unsubscribe') {
            setScreen('customer');
          }
        }
      })
      .catch(() => {
        if (!active) return;
        const pathname = typeof window !== 'undefined' ? normalizePathname(window.location.pathname) : '/';
        if (pathname === OWNER_DASHBOARD_PATH && typeof window !== 'undefined') {
          window.history.replaceState({}, '', '/');
          setScreen('home');
        }
      })
      .finally(() => {
        if (active) setSessionChecking(false);
      });

    return () => {
      active = false;
    };
  }, [verifyOwnerWithBackend]);

  const goHome = useCallback(() => {
    setScreen('home');
    if (typeof window !== 'undefined') {
      if (window.location.pathname !== '/' || window.location.search) {
        window.history.replaceState({}, '', '/');
      }
    }
  }, []);

  const handleLogout = useCallback(() => {
    const headers: Record<string, string> = {};
    if (session?.csrfToken) {
      headers['X-CSRF-Token'] = session.csrfToken;
    }
    if (session?.token) {
      headers.Authorization = `Bearer ${session.token}`;
    }
    fetch('/api/auth/logout', {
      method: 'POST',
      headers,
      credentials: 'same-origin',
    }).catch(() => {
      // Best-effort token revocation on backend
    });
    lastVerifiedOwnerKeyRef.current = null;
    setSession(null);
    setOwnerVerified(false);
    goHome();
  }, [session?.csrfToken, session?.token, goHome]);

  // Verify Owner authorization with backend whenever Owner Dashboard is active (without duplicating fresh login/restore checks)
  useEffect(() => {
    if (sessionChecking) return;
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

    const authKey = `${session.csrfToken || ''}|${session.token || ''}`;
    if (lastVerifiedOwnerKeyRef.current === authKey) {
      return;
    }

    verifyOwnerWithBackend(session.csrfToken, session.token).then((valid) => {
      if (!active) return;
      if (!valid) {
        lastVerifiedOwnerKeyRef.current = null;
        handleLogout();
      }
    });

    return () => {
      active = false;
    };
  }, [sessionChecking, screen, session, ownerVerified, verifyOwnerWithBackend, handleLogout]);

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
      const verified = await verifyOwnerWithBackend(nextSession.csrfToken, nextSession.token);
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

    if (nextSession.role === 'CUSTOMER') {
      setOwnerVerified(false);
      setSession(nextSession);
      setScreen('customer');
      return;
    }

    setOwnerVerified(false);
    setSession(nextSession);
    setScreen('mechanic');
  }

  if (sessionChecking && initialPortal.requestedOwnerDashboard) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 flex items-center justify-center p-6 text-sm font-semibold text-slate-600 dark:text-zinc-300">
        Restoring secure session...
      </div>
    );
  }

  let viewContent = (
    <HomeView
      isDark={isDark}
      onToggleTheme={() => setIsDark((d) => !d)}
      onCustomerClick={() => {
        setScreen('customer');
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', '/?portal=customer');
        }
      }}
      onMechanicLoginClick={() => {
        if (session?.role === 'MECHANIC') {
          setScreen('mechanic');
        } else {
          setScreen('login-mechanic');
        }
      }}
      onOwnerLoginClick={() => {
        if (session?.role === 'OWNER' && ownerVerified) {
          setScreen('owner');
        } else {
          setScreen('login-owner');
        }
      }}
    />
  );

  if (screen === 'customer') {
    viewContent = (
      <CustomerView
        onBack={goHome}
        initialTab={initialPortal.customerTab}
        initialCustomerCode={initialPortal.customerCode}
        session={session?.role === 'CUSTOMER' ? session : null}
        onAuthenticated={(custSession) => setSession(custSession)}
        onLogout={handleLogout}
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
        isOwnerAuthenticated={Boolean(session?.role === 'OWNER' && ownerVerified)}
        onBack={goHome}
      />
    );
  } else if (screen === 'unsubscribe') {
    viewContent = (
      <UnsubscribePage
        token={initialPortal.unsubscribeToken}
        onBackHome={goHome}
      />
    );
  }

  return (
    <>
      {viewContent}
      <PWAInstallAutoPopup disabled={screen === 'setup-code' || screen === 'unsubscribe'} />
      <OfflineIndicator />
    </>
  );
}
