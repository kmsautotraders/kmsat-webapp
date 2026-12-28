import { ChevronDown, LogOut, Menu, RefreshCw, Search, Settings, UserCheck, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { UserSession } from '../../types';
import { NotificationPanel, type NotificationItem } from './NotificationPanel';
import { LanguageToggle } from '../LanguageToggle';
import { PWAInstallButton } from '../PWAInstallButton';

export interface GlobalSearchMatch {
  id: string;
  label: string;
  meta: string;
  group: string;
  onSelect: () => void;
}

export interface TopHeaderProps {
  pageTitle: string;
  breadcrumbLabel: string;
  session: UserSession;
  refreshing: boolean;
  notifications: NotificationItem[];
  searchMatches: GlobalSearchMatch[];
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onOpenMobileMenu: () => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
  onLogout: () => void;
}

export function TopHeader({
  pageTitle,
  breadcrumbLabel,
  session,
  refreshing,
  notifications,
  searchMatches,
  searchQuery,
  onSearchQueryChange,
  onOpenMobileMenu,
  onRefresh,
  onOpenSettings,
  onLogout,
}: TopHeaderProps) {
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setSearchFocused(false);
        setProfileMenuOpen(false);
        setMobileSearchOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const displayName = session.fullName?.trim() || session.username || 'Owner';
  const usernameHandle = session.username?.trim() || 'owner';
  const initials = useMemo(() => {
    const parts = displayName.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
    }
    return displayName.slice(0, 2).toUpperCase() || 'OW';
  }, [displayName]);

  const showDropdown = searchFocused && searchQuery.trim().length > 0;

  return (
    <header className="sticky top-0 z-30 bg-white dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 shadow-xs no-print">
      <div className="h-16 px-4 sm:px-6 flex items-center justify-between gap-3">
        {/* Left: Hamburger + Breadcrumb + Page Title */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open ERP navigation menu"
            className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-700 text-[#1E293B] dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <nav aria-label="Breadcrumb" className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 truncate">
              <span>ERP Dashboard</span>
              <span className="mx-1.5 text-slate-300 dark:text-zinc-600" aria-hidden="true">/</span>
              <span className="text-[#2563EB] dark:text-blue-400">{breadcrumbLabel}</span>
            </nav>
            <h1 className="text-sm sm:text-base font-extrabold text-[#1E293B] dark:text-white truncate leading-tight">
              {pageTitle}
            </h1>
          </div>
        </div>

        {/* Center: Desktop Global Search */}
        <div ref={searchRef} className="hidden lg:block relative flex-1 max-w-md mx-4">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => {
              onSearchQueryChange(e.target.value);
              setSearchFocused(true);
            }}
            placeholder="Quick search modules, products, orders, invoices..."
            aria-label="Global ERP search"
            className="w-full min-h-[40px] pl-10 pr-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-[#F5F7FA] dark:bg-zinc-950 text-xs text-[#1E293B] dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:bg-white dark:focus:bg-zinc-900 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchQueryChange('')}
              aria-label="Clear quick search"
              className="min-h-[32px] min-w-[32px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 absolute right-1 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {showDropdown && (
            <div className="absolute left-0 right-0 top-full mt-2 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl shadow-xl z-50 max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800">
              {searchMatches.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 dark:text-zinc-400 text-center">
                  No matching modules or loaded records for &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                searchMatches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      m.onSelect();
                      setSearchFocused(false);
                      onSearchQueryChange('');
                    }}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/60 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#1E293B] dark:text-white truncate">
                        {m.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                        {m.meta}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-blue-400 text-[10px] font-bold shrink-0">
                      {m.group}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Right: Actions, Notifications & Profile Menu */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMobileSearchOpen((v) => !v)}
            aria-label="Toggle quick search"
            className="lg:hidden min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300 cursor-pointer"
          >
            <Search className="w-4 h-4" />
          </button>

          <LanguageToggle portal="management" compact />

          <PWAInstallButton compact />

          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh dashboard data"
            title="Refresh Dashboard"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#2563EB]' : ''}`} />
          </button>

          <NotificationPanel items={notifications} />

          {/* Profile Dropdown Menu */}
          <div ref={profileRef} className="relative pl-2 border-l border-slate-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setProfileMenuOpen((v) => !v)}
              aria-expanded={profileMenuOpen}
              aria-label="Owner account menu"
              className="min-h-[42px] px-2 py-1 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <span className="w-8 h-8 rounded-lg bg-[#12345A] text-white font-extrabold text-xs flex items-center justify-center shrink-0">
                {initials}
              </span>
              <span className="hidden sm:block text-left leading-tight max-w-[140px]">
                <span className="block text-xs font-bold text-[#1E293B] dark:text-white truncate">
                  {displayName}
                </span>
                <span className="block text-[11px] font-mono text-[#2563EB] dark:text-blue-400 truncate">
                  @{usernameHandle}
                </span>
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block shrink-0" />
            </button>

            {profileMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-2 w-60 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-xl z-50 overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-slate-100 dark:border-zinc-800 bg-[#F5F7FA] dark:bg-zinc-950/60">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span className="text-xs font-extrabold text-[#1E293B] dark:text-white truncate">
                      {displayName}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-zinc-400 truncate">
                    @{usernameHandle} · {session.role}
                  </div>
                </div>
                <div className="p-1.5 space-y-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onOpenSettings();
                    }}
                    className="w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-semibold text-[#1E293B] dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Settings className="w-4 h-4 text-slate-500" />
                    Users &amp; Settings
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2.5 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Logout
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Expandable Mobile Quick Search Row */}
      {mobileSearchOpen && (
        <div className="lg:hidden px-4 pb-3 border-t border-slate-100 dark:border-zinc-800 pt-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Search modules, products, orders, invoices..."
              aria-label="Mobile quick search"
              autoFocus
              className="w-full min-h-[42px] pl-9 pr-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-[#F5F7FA] dark:bg-zinc-950 text-xs text-[#1E293B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                aria-label="Clear search"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 absolute right-1 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {searchQuery.trim().length > 0 && (
            <div className="mt-2 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800">
              {searchMatches.length === 0 ? (
                <div className="p-3 text-xs text-slate-500 text-center">No matches found.</div>
              ) : (
                searchMatches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      m.onSelect();
                      onSearchQueryChange('');
                      setMobileSearchOpen(false);
                    }}
                    className="w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{m.label}</div>
                      <div className="text-[11px] text-slate-500 truncate">{m.meta}</div>
                    </div>
                    <span className="text-[10px] font-bold text-[#2563EB] shrink-0">{m.group}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </header>
  );
}
