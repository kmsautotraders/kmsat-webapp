/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { CustomerView } from './components/CustomerView';
import { HomeView } from './components/HomeView';
import { LoginView } from './components/LoginView';
import { ManagementDashboardView } from './components/ManagementDashboardView';
import { MechanicView } from './components/MechanicView';
import { OwnerView } from './components/OwnerView';
import { OfflineIndicator, PWAInstallAutoPopup } from './components/PWAInstallButton';
import { SetupCodeView } from './components/SetupCodeView';
import { StaffDashboardView } from './components/StaffDashboardView';
import { UnsubscribePage } from './components/UnsubscribePage';
import type { AppScreen, UserSession } from './types';

// Unified Management login (OWNER, ADMIN, STAFF) — legacy /kms-owner-access alias preserved
export const MANAGEMENT_LOGIN_PATH = '/management-login';
export const PRIVATE_OWNER_LOGIN_PATH = '/kms-owner-access';
export const OWNER_DASHBOARD_PATH = '/owner-dashboard';
export const ADMIN_DASHBOARD_PATH = '/admin-dashboard';
export const STAFF_LOGIN_PATH = '/staff-login';
export const STAFF_DASHBOARD_PATH = '/staff-dashboard';

// Separate Mechanic portal URLs
export const MECHANIC_LOGIN_PATH = '/mechanic-login';
export const MECHANIC_DASHBOARD_PATH = '/mechanic-dashboard';

// Separate Customer portal URLs
export const CUSTOMER_LOGIN_PATH = '/customer-login';
export const CUSTOMER_PORTAL_PATH = '/customer-portal';

function normalizePathname(pathname: string): string {
  const cleaned = pathname.replace(/\/+$/, '');
  return cleaned || '/';
}

function getDashboardPathForRole(role: UserSession['role']): string {
  if (role === 'OWNER') return OWNER_DASHBOARD_PATH;
  if (role === 'ADMIN') return ADMIN_DASHBOARD_PATH;
  if (role === 'STAFF') return STAFF_DASHBOARD_PATH;
  if (role === 'MECHANIC') return MECHANIC_DASHBOARD_PATH;
  return CUSTOMER_PORTAL_PATH;
}

function getLoginPathForProtectedPath(pathname: string): string {
  if (
    pathname === OWNER_DASHBOARD_PATH ||
    pathname === ADMIN_DASHBOARD_PATH ||
    pathname === MANAGEMENT_LOGIN_PATH ||
    pathname === PRIVATE_OWNER_LOGIN_PATH
  ) {
    return MANAGEMENT_LOGIN_PATH;
  }
  if (pathname === STAFF_DASHBOARD_PATH || pathname === STAFF_LOGIN_PATH) {
    return STAFF_LOGIN_PATH;
  }
  if (pathname === MECHANIC_DASHBOARD_PATH || pathname === MECHANIC_LOGIN_PATH) {
    return MECHANIC_LOGIN_PATH;
  }
  if (pathname === CUSTOMER_PORTAL_PATH || pathname === CUSTOMER_LOGIN_PATH) {
    return CUSTOMER_LOGIN_PATH;
  }
  return '/';
}

function getScreenForRole(role: UserSession['role']): AppScreen {
  if (role === 'OWNER') return 'owner';
  if (role === 'ADMIN') return 'admin';
  if (role === 'STAFF') return 'staff';
  if (role === 'MECHANIC') return 'mechanic';
  return 'customer';
}

function getLoginScreenForPath(pathname: string): AppScreen {
  if (pathname === MANAGEMENT_LOGIN_PATH || pathname === PRIVATE_OWNER_LOGIN_PATH) return 'login-management';
  if (pathname === STAFF_LOGIN_PATH) return 'login-staff';
  if (pathname === MECHANIC_LOGIN_PATH) return 'login-mechanic';
  if (pathname === CUSTOMER_LOGIN_PATH) return 'login-customer';
  return 'home';
}

function isProtectedDashboardPath(pathname: string): boolean {
  return (
    pathname === OWNER_DASHBOARD_PATH ||
    pathname === ADMIN_DASHBOARD_PATH ||
    pathname === STAFF_DASHBOARD_PATH ||
    pathname === MECHANIC_DASHBOARD_PATH ||
    pathname === CUSTOMER_PORTAL_PATH
  );
}

function getVerifyEndpointForRole(role: UserSession['role']): string {
  if (role === 'OWNER') return '/api/auth/verify-owner';
  if (role === 'ADMIN') return '/api/auth/verify-admin';
  if (role === 'STAFF') return '/api/auth/verify-staff';
  if (role === 'MECHANIC') return '/api/auth/verify-mechanic';
  return '/api/auth/verify-customer';
}

function getInitialPortalState(): {
  screen: AppScreen;
  customerTab: 'catalog' | 'ledger';
  customerCode: string;
  mechanicUser: string;
  unsubscribeToken: string;
  requestedProtectedDashboard: boolean;
} {
  if (typeof window === 'undefined') {
    return {
      screen: 'home',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: '',
      unsubscribeToken: '',
      requestedProtectedDashboard: false,
    };
  }

  const pathname = normalizePathname(window.location.pathname);
  const params = new URLSearchParams(window.location.search);
  const portal = (params.get('portal') || '').trim().toLowerCase();
  const tab = (params.get('tab') || '').trim().toLowerCase();
  const cid = (params.get('cid') || '').trim().toUpperCase().slice(0, 40);
  const user = (params.get('user') || '').trim().slice(0, 40);
  const unsubscribeToken = (params.get('token') || '').trim().slice(0, 128);

  if (pathname === MANAGEMENT_LOGIN_PATH || pathname === PRIVATE_OWNER_LOGIN_PATH) {
    return {
      screen: 'login-management',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: '',
      unsubscribeToken: '',
      requestedProtectedDashboard: false,
    };
  }
  if (pathname === STAFF_LOGIN_PATH) {
    return {
      screen: 'login-staff',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: '',
      unsubscribeToken: '',
      requestedProtectedDashboard: false,
    };
  }
  if (pathname === MECHANIC_LOGIN_PATH) {
    return {
      screen: 'login-mechanic',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: user,
      unsubscribeToken: '',
      requestedProtectedDashboard: false,
    };
  }
  if (pathname === CUSTOMER_LOGIN_PATH) {
    return {
      screen: 'login-customer',
      customerTab: tab === 'ledger' ? 'ledger' : 'catalog',
      customerCode: cid,
      mechanicUser: '',
      unsubscribeToken: '',
      requestedProtectedDashboard: false,
    };
  }
  if (isProtectedDashboardPath(pathname)) {
    return {
      screen: getLoginScreenForPath(getLoginPathForProtectedPath(pathname)),
      customerTab: tab === 'ledger' ? 'ledger' : 'catalog',
      customerCode: cid,
      mechanicUser: user,
      unsubscribeToken: '',
      requestedProtectedDashboard: true,
    };
  }
  if (pathname === '/unsubscribe') {
    return {
      screen: 'unsubscribe',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: '',
      unsubscribeToken,
      requestedProtectedDashboard: false,
    };
  }
  if (pathname === '/setup-code') {
    return {
      screen: 'setup-code',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: '',
      unsubscribeToken: '',
      requestedProtectedDashboard: false,
    };
  }
  if (portal === 'customer') {
    return {
      screen: 'login-customer',
      customerTab: tab === 'ledger' ? 'ledger' : 'catalog',
      customerCode: cid,
      mechanicUser: '',
      unsubscribeToken: '',
      requestedProtectedDashboard: true,
    };
  }
  if (portal === 'mechanic') {
    return {
      screen: 'login-mechanic',
      customerTab: 'catalog',
      customerCode: '',
      mechanicUser: user,
      unsubscribeToken: '',
      requestedProtectedDashboard: true,
    };
  }
  return {
    screen: 'home',
    customerTab: 'catalog',
    customerCode: '',
    mechanicUser: '',
    unsubscribeToken: '',
    requestedProtectedDashboard: false,
  };
}

export default function App() {
  const [initialPortal] = useState(getInitialPortalState);
  const [screen, setScreen] = useState<AppScreen>(initialPortal.screen);
  const [session, setSession] = useState<UserSession | null>(null);
  const [roleVerified, setRoleVerified] = useState(false);
  const [sessionChecking, setSessionChecking] = useState(true);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

  // Clear stale demo/cached product storage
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

  const lastVerifiedKeyRef = useRef<string | null>(null);
  const inflightVerifyRef = useRef<{ key: string; promise: Promise<boolean> } | null>(null);

  const verifyRoleWithBackend = useCallback(
    async (role: UserSession['role'], csrfToken?: string, bearerToken?: string): Promise<boolean> => {
      const authKey = `${role}|${csrfToken || ''}|${bearerToken || ''}`;
      if (inflightVerifyRef.current && inflightVerifyRef.current.key === authKey) {
        return inflightVerifyRef.current.promise;
      }

      const promise = (async () => {
        try {
          const headers: Record<string, string> = {};
          if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
          if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
          const res = await fetch(getVerifyEndpointForRole(role), {
            headers,
            credentials: 'same-origin',
            cache: 'no-store',
          });
          if (!res.ok) return false;
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!ct.includes('application/json')) return false;
          const data = (await res.json()) as {
            ok?: boolean;
            authorized?: boolean;
            user?: { role?: string };
          };
          const ok = Boolean(data.ok && data.authorized && data.user?.role === role);
          if (ok) lastVerifiedKeyRef.current = authKey;
          return ok;
        } catch {
          return false;
        }
      })();

      inflightVerifyRef.current = { key: authKey, promise };
      void promise.finally(() => {
        if (inflightVerifyRef.current?.promise === promise) {
          inflightVerifyRef.current = null;
        }
      });
      return promise;
    },
    []
  );

  // Restore and strictly verify active HttpOnly cookie session on page load / refresh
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
            role: UserSession['role'];
            customerCode?: string;
            staffCode?: string;
          } | null;
        };
      })
      .then(async (data) => {
        if (!active) return;
        const pathname = typeof window !== 'undefined' ? normalizePathname(window.location.pathname) : '/';

        if (!data || !data.ok || !data.authenticated || !data.user) {
          setSession(null);
          setRoleVerified(false);
          if (isProtectedDashboardPath(pathname) && typeof window !== 'undefined') {
            const loginPath = getLoginPathForProtectedPath(pathname);
            window.history.replaceState({}, '', loginPath);
            setScreen(getLoginScreenForPath(loginPath));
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
          staffCode: data.user.staffCode,
        };

        const verified = await verifyRoleWithBackend(hydrated.role, hydrated.csrfToken);
        if (!active) return;
        if (!verified) {
          setSession(null);
          setRoleVerified(false);
          if (isProtectedDashboardPath(pathname) && typeof window !== 'undefined') {
            const loginPath = getLoginPathForProtectedPath(pathname);
            window.history.replaceState({}, '', loginPath);
            setScreen(getLoginScreenForPath(loginPath));
          }
          return;
        }

        setSession(hydrated);
        setRoleVerified(true);

        if (pathname === '/setup-code' || pathname === '/unsubscribe') {
          return;
        }

        // Prevent cross-portal access: always route authenticated user strictly to their own role dashboard
        const allowedPath = getDashboardPathForRole(hydrated.role);
        if (pathname !== allowedPath && pathname !== '/') {
          window.history.replaceState({}, '', allowedPath);
          setScreen(getScreenForRole(hydrated.role));
          return;
        }
        if (pathname === allowedPath) {
          setScreen(getScreenForRole(hydrated.role));
          return;
        }
        // Keep public home page clean when explicitly visiting /
        setScreen('home');
      })
      .catch(() => {
        if (!active) return;
        const pathname = typeof window !== 'undefined' ? normalizePathname(window.location.pathname) : '/';
        if (isProtectedDashboardPath(pathname) && typeof window !== 'undefined') {
          const loginPath = getLoginPathForProtectedPath(pathname);
          window.history.replaceState({}, '', loginPath);
          setScreen(getLoginScreenForPath(loginPath));
        }
      })
      .finally(() => {
        if (active) setSessionChecking(false);
      });

    return () => {
      active = false;
    };
  }, [verifyRoleWithBackend]);

  const goHome = useCallback(() => {
    setScreen('home');
    if (typeof window !== 'undefined' && (window.location.pathname !== '/' || window.location.search)) {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  const openPortalLogin = useCallback(
    (loginPath: '/mechanic-login' | '/customer-login') => {
      if (loginPath === MECHANIC_LOGIN_PATH) {
        if (session && roleVerified && session.role === 'MECHANIC') {
          if (typeof window !== 'undefined') {
            window.history.pushState({}, '', MECHANIC_DASHBOARD_PATH);
          }
          setScreen('mechanic');
        } else {
          if (typeof window !== 'undefined') {
            window.history.pushState({}, '', MECHANIC_LOGIN_PATH);
          }
          setScreen('login-mechanic');
        }
        return;
      }
      if (session && roleVerified && session.role === 'CUSTOMER') {
        if (typeof window !== 'undefined') {
          window.history.pushState({}, '', CUSTOMER_PORTAL_PATH);
        }
        setScreen('customer');
      } else {
        if (typeof window !== 'undefined') {
          window.history.pushState({}, '', CUSTOMER_LOGIN_PATH);
        }
        setScreen('login-customer');
      }
    },
    [session, roleVerified]
  );

  const handleLogout = useCallback(
    (redirectPath?: string) => {
      const headers: Record<string, string> = {};
      if (session?.csrfToken) headers['X-CSRF-Token'] = session.csrfToken;
      if (session?.token) headers.Authorization = `Bearer ${session.token}`;
      fetch('/api/auth/logout', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
      }).catch(() => {
        // Best-effort token revocation on backend
      });
      const targetLoginPath =
        redirectPath ||
        (session?.role === 'MECHANIC'
          ? MECHANIC_LOGIN_PATH
          : session?.role === 'CUSTOMER'
            ? CUSTOMER_LOGIN_PATH
            : MANAGEMENT_LOGIN_PATH);
      lastVerifiedKeyRef.current = null;
      setSession(null);
      setRoleVerified(false);
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', targetLoginPath);
      }
      setScreen(targetLoginPath === '/' ? 'home' : getLoginScreenForPath(targetLoginPath));
    },
    [session?.csrfToken, session?.token, session?.role]
  );

  // Guard every protected dashboard screen against unauthorized direct access or expired role sessions
  useEffect(() => {
    if (sessionChecking) return;
    let active = true;
    const pathname = typeof window !== 'undefined' ? normalizePathname(window.location.pathname) : '/';

    const screenRoleMap: Partial<Record<AppScreen, UserSession['role']>> = {
      owner: 'OWNER',
      admin: 'ADMIN',
      staff: 'STAFF',
      mechanic: 'MECHANIC',
      customer: 'CUSTOMER',
    };

    const requiredRole = screenRoleMap[screen];
    const pathRequiredRole: UserSession['role'] | null =
      pathname === OWNER_DASHBOARD_PATH
        ? 'OWNER'
        : pathname === ADMIN_DASHBOARD_PATH
          ? 'ADMIN'
          : pathname === STAFF_DASHBOARD_PATH
            ? 'STAFF'
            : pathname === MECHANIC_DASHBOARD_PATH
              ? 'MECHANIC'
              : pathname === CUSTOMER_PORTAL_PATH
                ? 'CUSTOMER'
                : null;

    const enforcedRole = requiredRole || pathRequiredRole;
    if (!enforcedRole) return;

    if (!session || !roleVerified || session.role !== enforcedRole) {
      const loginPath = getLoginPathForProtectedPath(getDashboardPathForRole(enforcedRole));
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', loginPath);
      }
      setScreen(getLoginScreenForPath(loginPath));
      return;
    }

    const authKey = `${session.role}|${session.csrfToken || ''}|${session.token || ''}`;
    if (lastVerifiedKeyRef.current === authKey) return;

    verifyRoleWithBackend(session.role, session.csrfToken, session.token).then((valid) => {
      if (!active) return;
      if (!valid) {
        lastVerifiedKeyRef.current = null;
        handleLogout(getLoginPathForProtectedPath(getDashboardPathForRole(enforcedRole)));
      }
    });

    return () => {
      active = false;
    };
  }, [sessionChecking, screen, session, roleVerified, verifyRoleWithBackend, handleLogout]);

  // Synchronize browser Back/Forward navigation with strict role enforcement
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const pathname = normalizePathname(window.location.pathname);
      if (isProtectedDashboardPath(pathname)) {
        if (session && roleVerified && getDashboardPathForRole(session.role) === pathname) {
          setScreen(getScreenForRole(session.role));
        } else {
          const loginPath = getLoginPathForProtectedPath(pathname);
          window.history.replaceState({}, '', loginPath);
          setScreen(getLoginScreenForPath(loginPath));
        }
        return;
      }
      if (pathname === MANAGEMENT_LOGIN_PATH || pathname === PRIVATE_OWNER_LOGIN_PATH) {
        if (session && roleVerified && (session.role === 'OWNER' || session.role === 'ADMIN' || session.role === 'STAFF')) {
          const dest = getDashboardPathForRole(session.role);
          window.history.replaceState({}, '', dest);
          setScreen(getScreenForRole(session.role));
        } else {
          setScreen('login-management');
        }
        return;
      }
      if (pathname === STAFF_LOGIN_PATH) {
        if (session && roleVerified && session.role === 'STAFF') {
          window.history.replaceState({}, '', STAFF_DASHBOARD_PATH);
          setScreen('staff');
        } else {
          setScreen('login-staff');
        }
        return;
      }
      if (pathname === MECHANIC_LOGIN_PATH) {
        if (session && roleVerified && session.role === 'MECHANIC') {
          window.history.replaceState({}, '', MECHANIC_DASHBOARD_PATH);
          setScreen('mechanic');
        } else {
          setScreen('login-mechanic');
        }
        return;
      }
      if (pathname === CUSTOMER_LOGIN_PATH) {
        if (session && roleVerified && session.role === 'CUSTOMER') {
          window.history.replaceState({}, '', CUSTOMER_PORTAL_PATH);
          setScreen('customer');
        } else {
          setScreen('login-customer');
        }
        return;
      }
      const next = getInitialPortalState();
      setScreen(next.screen);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [session, roleVerified]);

  async function handleAuthenticated(nextSession: UserSession) {
    const verified = await verifyRoleWithBackend(
      nextSession.role,
      nextSession.csrfToken,
      nextSession.token
    );
    if (!verified) {
      setSession(null);
      setRoleVerified(false);
      return;
    }
    const targetPath = getDashboardPathForRole(nextSession.role);
    setSession(nextSession);
    setRoleVerified(true);
    setScreen(getScreenForRole(nextSession.role));
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', targetPath);
    }
  }

  if (sessionChecking && initialPortal.requestedProtectedDashboard) {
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
      onNavigateLogin={openPortalLogin}
    />
  );

  if (screen === 'login-management') {
    viewContent = (
      <LoginView
        portalMode="management"
        onBack={goHome}
        onAuthenticated={handleAuthenticated}
      />
    );
  } else if (screen === 'login-staff') {
    viewContent = (
      <LoginView
        portalMode="staff"
        onBack={goHome}
        onAuthenticated={handleAuthenticated}
      />
    );
  } else if (screen === 'login-mechanic') {
    viewContent = (
      <LoginView
        portalMode="mechanic"
        initialUsername={initialPortal.mechanicUser}
        onBack={goHome}
        onAuthenticated={handleAuthenticated}
      />
    );
  } else if (screen === 'login-customer') {
    viewContent = (
      <LoginView
        portalMode="customer"
        initialUsername={initialPortal.customerCode}
        onBack={goHome}
        onAuthenticated={handleAuthenticated}
      />
    );
  } else if (screen === 'owner' && session && session.role === 'OWNER' && roleVerified) {
    viewContent = <OwnerView session={session} onLogout={() => handleLogout(MANAGEMENT_LOGIN_PATH)} />;
  } else if (screen === 'admin' && session && session.role === 'ADMIN' && roleVerified) {
    viewContent = (
      <ManagementDashboardView
        session={session}
        roleScope="ADMIN"
        onLogout={() => handleLogout(MANAGEMENT_LOGIN_PATH)}
      />
    );
  } else if (screen === 'staff' && session && session.role === 'STAFF' && roleVerified) {
    viewContent = (
      <StaffDashboardView
        session={session}
        onLogout={() => handleLogout(STAFF_LOGIN_PATH)}
      />
    );
  } else if (screen === 'mechanic' && session && session.role === 'MECHANIC' && roleVerified) {
    viewContent = <MechanicView session={session} onLogout={() => handleLogout(MECHANIC_LOGIN_PATH)} />;
  } else if (screen === 'customer' && session && session.role === 'CUSTOMER' && roleVerified) {
    viewContent = (
      <CustomerView
        onBack={goHome}
        initialTab={initialPortal.customerTab}
        initialCustomerCode={initialPortal.customerCode || session.customerCode || ''}
        session={session}
        onAuthenticated={(custSession) => {
          void handleAuthenticated(custSession);
        }}
        onLogout={() => handleLogout(CUSTOMER_LOGIN_PATH)}
      />
    );
  } else if (screen === 'setup-code') {
    viewContent = (
      <SetupCodeView
        isOwnerAuthenticated={Boolean(session?.role === 'OWNER' && roleVerified)}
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
