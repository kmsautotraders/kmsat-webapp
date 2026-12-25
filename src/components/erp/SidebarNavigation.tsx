import { ChevronLeft, ChevronRight, LogOut, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface SidebarNavItem<T extends string = string> {
  id: T;
  label: string;
  icon: LucideIcon;
  badgeCount?: number;
}

export interface SidebarNavigationProps<T extends string = string> {
  items: Array<SidebarNavItem<T>>;
  activeId: T;
  collapsed: boolean;
  mobileOpen: boolean;
  onSelect: (id: T) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onLogout: () => void;
}

export function SidebarNavigation<T extends string>({
  items,
  activeId,
  collapsed,
  mobileOpen,
  onSelect,
  onToggleCollapse,
  onCloseMobile,
  onLogout,
}: SidebarNavigationProps<T>) {
  return (
    <>
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs md:hidden no-print"
        />
      )}

      <aside
        aria-label="Primary ERP Navigation"
        className={`fixed md:sticky top-0 left-0 z-50 h-screen bg-[#12345A] text-white flex flex-col transition-all duration-200 shrink-0 no-print border-r border-white/10 ${
          collapsed ? 'w-[76px]' : 'w-64'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}
      >
        {/* Brand Header */}
        <div className="h-16 px-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          {!collapsed ? (
            <div className="min-w-0">
              <div className="text-sm font-black tracking-wide text-white uppercase truncate">
                KMS AUTO TRADERS
              </div>
              <div className="text-[11px] font-medium text-blue-200/80 truncate">
                ERP Management
              </div>
            </div>
          ) : (
            <div className="text-sm font-black tracking-wider text-white mx-auto" title="KMS AUTO TRADERS">
              KMS
            </div>
          )}

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden md:flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg hover:bg-white/10 text-blue-100/80 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation drawer"
            className="md:hidden min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-white/10 text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-1">
          {items.map((item) => {
            const Icon = item.icon;
            const active = activeId === item.id;
            const showBadge = typeof item.badgeCount === 'number' && item.badgeCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelect(item.id);
                  onCloseMobile();
                }}
                aria-current={active ? 'page' : undefined}
                title={collapsed ? item.label : undefined}
                className={`w-full min-h-[44px] px-3 rounded-xl text-xs font-semibold flex items-center gap-3 transition-colors cursor-pointer ${
                  collapsed ? 'justify-center px-2' : 'justify-between'
                } ${
                  active
                    ? 'bg-[#2563EB] text-white shadow-sm'
                    : 'text-blue-100/85 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {!collapsed && <span className="truncate text-left">{item.label}</span>}
                </span>
                {!collapsed && showBadge && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-bold shrink-0 ${
                      active ? 'bg-white/20 text-white' : 'bg-[#2563EB] text-white'
                    }`}
                  >
                    {item.badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Separate Logout */}
        <div className="p-3 border-t border-white/10 shrink-0">
          <button
            type="button"
            onClick={onLogout}
            title="Logout"
            className={`w-full min-h-[44px] px-3 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-100 text-xs font-bold flex items-center gap-3 transition-colors cursor-pointer ${
              collapsed ? 'justify-center px-2' : ''
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span>Logout</span>}
          </button>
        </div>
      </aside>
    </>
  );
}
