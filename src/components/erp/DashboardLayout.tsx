import type { ReactNode } from 'react';
import type { UserSession } from '../../types';
import type { NotificationItem } from './NotificationPanel';
import { SidebarNavigation, type SidebarNavItem } from './SidebarNavigation';
import { TopHeader, type GlobalSearchMatch } from './TopHeader';

export interface DashboardLayoutProps<T extends string> {
  navItems: Array<SidebarNavItem<T>>;
  activeId: T;
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;
  pageTitle: string;
  breadcrumbLabel: string;
  session: UserSession;
  refreshing: boolean;
  notifications: NotificationItem[];
  searchMatches: GlobalSearchMatch[];
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onSelectNav: (id: T) => void;
  onToggleCollapse: () => void;
  onOpenMobileMenu: () => void;
  onCloseMobileMenu: () => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
  onLogout: () => void;
  mobileQuickNavIds?: T[];
  children: ReactNode;
}

export function DashboardLayout<T extends string>({
  navItems,
  activeId,
  sidebarCollapsed,
  mobileMenuOpen,
  pageTitle,
  breadcrumbLabel,
  session,
  refreshing,
  notifications,
  searchMatches,
  searchQuery,
  onSearchQueryChange,
  onSelectNav,
  onToggleCollapse,
  onOpenMobileMenu,
  onCloseMobileMenu,
  onRefresh,
  onOpenSettings,
  onLogout,
  mobileQuickNavIds,
  children,
}: DashboardLayoutProps<T>) {
  const quickItems = mobileQuickNavIds
    ? navItems.filter((item) => mobileQuickNavIds.includes(item.id))
    : [];

  return (
    <div className="min-h-screen bg-[#F5F7FA] dark:bg-zinc-950 text-[#1E293B] dark:text-zinc-100 flex flex-col md:flex-row">
      <SidebarNavigation
        items={navItems}
        activeId={activeId}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        onSelect={onSelectNav}
        onToggleCollapse={onToggleCollapse}
        onCloseMobile={onCloseMobileMenu}
        onLogout={onLogout}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopHeader
          pageTitle={pageTitle}
          breadcrumbLabel={breadcrumbLabel}
          session={session}
          refreshing={refreshing}
          notifications={notifications}
          searchMatches={searchMatches}
          searchQuery={searchQuery}
          onSearchQueryChange={onSearchQueryChange}
          onOpenMobileMenu={onOpenMobileMenu}
          onRefresh={onRefresh}
          onOpenSettings={onOpenSettings}
          onLogout={onLogout}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-20 md:pb-8 space-y-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>

        {/* Compact Mobile Bottom Quick Navigation (no-print, <=56px) */}
        {quickItems.length > 0 && (
          <nav
            aria-label="Mobile quick navigation"
            className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-white dark:bg-zinc-900 border-t border-slate-200 dark:border-zinc-800 grid grid-flow-col auto-cols-fr no-print"
          >
            {quickItems.map((item) => {
              const Icon = item.icon;
              const active = activeId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectNav(item.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer ${
                    active
                      ? 'text-[#2563EB] dark:text-blue-400'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="truncate max-w-[68px]">{item.label.split(' ')[0]}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
