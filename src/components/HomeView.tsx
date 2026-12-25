import { ArrowRight, Moon, Settings, ShieldCheck, ShoppingBag, Sun, Wrench } from 'lucide-react';
import { useState } from 'react';
import { CustomerEnquiryModal } from './CustomerEnquiryModal';
import { EmailLeadPopup } from './EmailLeadPopup';
import { PWAInstallButton } from './PWAInstallButton';
import { useVisitorTracker } from '../utils/useVisitorTracker';

interface HomeViewProps {
  isDark: boolean;
  onToggleTheme: () => void;
  onCustomerClick: () => void;
  onMechanicLoginClick: () => void;
  onOwnerLoginClick: () => void;
}

export function HomeView({
  isDark,
  onToggleTheme,
  onCustomerClick,
  onMechanicLoginClick,
  onOwnerLoginClick,
}: HomeViewProps) {
  useVisitorTracker('/');
  const [logoError, setLogoError] = useState(false);
  const [showEnquiryModal, setShowEnquiryModal] = useState(false);

  return (
    <div className="min-h-screen flex flex-col justify-between bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100">
      {/* Top Bar */}
      <header className="w-full border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <span className="text-lg font-extrabold tracking-tight text-[#065295] dark:text-[#5EA8EC] whitespace-nowrap shrink-0">
            KMS AUTO TRADERS
          </span>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-zinc-400">
            <button
              type="button"
              onClick={onCustomerClick}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              CUSTOMER LOGIN
            </button>
            <button
              type="button"
              onClick={onMechanicLoginClick}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              MECHANIC LOGIN
            </button>
            <button
              type="button"
              onClick={onOwnerLoginClick}
              className="hover:text-[#12345A] dark:hover:text-[#5EA8EC] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              OWNER / ADMIN
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle color theme"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-700 dark:text-zinc-200 hover:border-emerald-600 dark:hover:border-emerald-500 transition-colors cursor-pointer"
            >
              {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Premam Endeavor Promotional Banner */}
      <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 pt-6">
        <a
          href="https://gen-lang-client-0049776126.web.app/"
          target="_blank"
          rel="noopener noreferrer"
          className="block group bg-gradient-to-r from-[#082B60] via-[#064A94] to-[#087B55] text-white rounded-2xl p-5 sm:p-7 shadow-lg hover:shadow-xl transition-all duration-200 border border-amber-400/50 relative overflow-hidden cursor-pointer"
        >
          <div className="absolute right-0 top-0 bottom-0 w-2/5 bg-gradient-to-l from-amber-400/20 via-blue-400/10 to-transparent pointer-events-none hidden md:block" />

          <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
            {/* Left: Official Logo & Brand */}
            <div className="flex items-center gap-4 sm:gap-5 shrink-0">
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-white rounded-2xl p-2 shadow-md border border-amber-400/60 flex items-center justify-center overflow-hidden shrink-0">
                <img
                  src="/assets/aistudio/Glossy_Navy_P_Finance_Logo_5884330c.png"
                  alt="Premam Endeavor Logo"
                  className="w-full h-full object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs sm:text-sm font-black tracking-wider text-amber-300 uppercase">
                    PREMAM ENDEAVOR
                  </span>
                  <span className="text-[10px] sm:text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-200 border border-amber-400/40">
                    Manage Better. Grow Smarter.
                  </span>
                </div>
                <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-white group-hover:text-amber-200 transition-colors">
                  Accounting. Administration. Business Support.
                </h2>
              </div>
            </div>

            {/* Center: Description & Highlights */}
            <div className="space-y-2 max-w-xl">
              <p className="text-xs sm:text-sm text-slate-100 font-medium leading-relaxed">
                Reliable Accounting, Administration &amp; Back-Office Support for Startups and Growing Businesses.
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-amber-300 font-semibold">
                <span className="flex items-center gap-1.5">📈 Grow Your Business</span>
                <span className="flex items-center gap-1.5">⚙️ Streamline Operations</span>
                <span className="flex items-center gap-1.5">🚀 Focus on Growth</span>
              </div>
            </div>

            {/* Right: CTA Button */}
            <div className="shrink-0 w-full lg:w-auto flex justify-end">
              <span className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#F2C14E] hover:bg-amber-300 text-[#082B60] text-xs sm:text-sm font-extrabold shadow-md transition-all whitespace-nowrap cursor-pointer">
                Explore Premam Endeavor →
              </span>
            </div>
          </div>
        </a>
      </div>

      {/* Main Split Content */}
      <main className="flex-1 flex items-center">
        <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-10 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Identity & Overview */}
          <section className="lg:col-span-6 space-y-6">
            <div className="flex items-center gap-4">
              <div className="w-20 h-20 rounded-2xl bg-white border border-slate-200 dark:border-zinc-800 p-1.5 flex items-center justify-center overflow-hidden shrink-0">
                {logoError ? (
                  <div className="w-full h-full rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-700">
                    <Settings className="w-8 h-8" />
                  </div>
                ) : (
                  <img
                    src="/src/assets/images/kms_auto_logo_1796019998166.jpg"
                    alt="KMS Auto Traders logo"
                    referrerPolicy="no-referrer"
                    onError={() => setLogoError(true)}
                    className="w-full h-full object-contain rounded-xl"
                  />
                )}
              </div>
              <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                Retail &amp; Wholesale Two-Wheeler Spare Parts
              </p>
            </div>
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[#065295] dark:text-[#5EA8EC] text-balance">
              KMS AUTO TRADERS
            </h1>
            <p className="text-base sm:text-lg font-semibold text-slate-700 dark:text-zinc-300">
              TWO WHEELER SPARE PARTS STOCK MANAGEMENT SYSTEM
            </p>
            <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-400 max-w-xl leading-relaxed">
              Check real-time part availability, retail prices, customer reward ledger, and special mechanic trade pricing with server-verified role access.
            </p>

            <div className="pt-2 border-t border-slate-200 dark:border-zinc-800 grid grid-cols-2 gap-4 max-w-md">
              <div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">Customer Access</div>
                <div className="text-sm font-semibold mt-0.5">Retail Catalog &amp; Ledger</div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">Mechanic Access</div>
                <div className="text-sm font-semibold mt-0.5">Trade Rates &amp; Orders</div>
              </div>
            </div>
          </section>

          {/* Right Action Launcher (Customer, Mechanic & Owner/Admin) */}
          <section className="lg:col-span-6">
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-4">
              <div className="mb-2">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">Select Portal</h2>
                <p className="text-sm text-slate-500 dark:text-zinc-400">
                  Choose your role to continue
                </p>
              </div>

              {/* 1. CUSTOMER LOGIN */}
              <button
                type="button"
                onClick={onCustomerClick}
                className="w-full min-h-[84px] px-5 py-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:scale-[0.99] text-white flex items-center justify-between gap-4 transition-all text-left cursor-pointer"
              >
                <div className="flex items-center gap-4">
                  <div className="w-11 h-11 rounded-lg bg-emerald-600 flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <div className="text-base font-bold tracking-tight">CUSTOMER LOGIN</div>
                    <div className="text-xs text-emerald-100">
                      Search spare parts, retail prices, stock &amp; customer ledger
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-5 h-5 shrink-0" />
              </button>

              {/* 2. MECHANIC LOGIN */}
              <button
                type="button"
                onClick={onMechanicLoginClick}
                className="w-full min-h-[84px] px-5 py-4 rounded-xl bg-slate-50 dark:bg-zinc-950 hover:bg-emerald-50 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-800 hover:border-emerald-600 dark:hover:border-emerald-500 active:scale-[0.99] text-slate-900 dark:text-white flex items-center justify-between gap-4 transition-all text-left cursor-pointer"
              >
                <div className="flex items-center gap-4">
                  <div className="w-11 h-11 rounded-lg bg-emerald-100 dark:bg-emerald-950 flex items-center justify-center shrink-0">
                    <Wrench className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                  </div>
                  <div>
                    <div className="text-base font-bold tracking-tight">MECHANIC LOGIN</div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      Sign in for special mechanic trade rates &amp; stock search
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-5 h-5 text-slate-400 shrink-0" />
              </button>

              {/* 3. ADMIN / OWNER LOGIN */}
              <button
                type="button"
                onClick={onOwnerLoginClick}
                className="w-full min-h-[80px] px-5 py-4 rounded-xl bg-[#12345A] hover:bg-[#0D2847] active:scale-[0.99] text-white border border-[#12345A] flex items-center justify-between gap-4 transition-all text-left cursor-pointer"
              >
                <div className="flex items-center gap-4">
                  <div className="w-11 h-11 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <div className="text-base font-bold tracking-tight">OWNER / ADMIN LOGIN</div>
                    <div className="text-xs text-slate-200">
                      Manage inventory, auto pricing, invoices, accounting &amp; security
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-5 h-5 text-slate-200 shrink-0" />
              </button>
            </div>
          </section>
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-zinc-400">
          <span>KMS Auto Traders · Two-Wheeler Spare Parts Retail &amp; Wholesale</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowEnquiryModal(true)}
              className="text-emerald-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
            >
              Spare Parts Enquiry Form
            </button>
            <span>·</span>
            <span>Role-Verified Stock &amp; Pricing System</span>
          </div>
        </div>
      </footer>
      <EmailLeadPopup />
      <CustomerEnquiryModal isOpen={showEnquiryModal} onClose={() => setShowEnquiryModal(false)} />
    </div>
  );
}
