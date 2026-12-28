import { LogIn, MessageSquare, Moon, Settings, Sun, Wrench } from 'lucide-react';
import { useEffect, useState, type MouseEvent } from 'react';
import { PORTAL_TEXT, usePortalLanguage } from '../utils/i18n';
import { useVisitorTracker } from '../utils/useVisitorTracker';
import { CustomerEnquiryModal } from './CustomerEnquiryModal';
import { EmailLeadPopup } from './EmailLeadPopup';
import { LanguageToggle } from './LanguageToggle';
import { PublicSpecialOffers } from './PublicSpecialOffers';
import { PWAInstallButton } from './PWAInstallButton';

interface HomeViewProps {
  isDark: boolean;
  onToggleTheme: () => void;
  onNavigateLogin?: (loginPath: '/mechanic-login' | '/customer-login') => void;
}

const DEFAULT_HERO_IMAGE_URL = '/src/assets/images/regenerated_image_1798424465542.png';

export function HomeView({ isDark, onToggleTheme, onNavigateLogin }: HomeViewProps) {
  useVisitorTracker('/');
  const { lang } = usePortalLanguage('home');
  const t = PORTAL_TEXT[lang];
  const [logoError, setLogoError] = useState(false);
  const [heroImageUrl, setHeroImageUrl] = useState<string>(DEFAULT_HERO_IMAGE_URL);
  const [heroImageError, setHeroImageError] = useState(false);
  const [showEnquiryModal, setShowEnquiryModal] = useState(false);
  const [enquiryRequirement, setEnquiryRequirement] = useState<string>('');

  useEffect(() => {
    let active = true;
    fetch('/api/public/hero-image', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; imageUrl?: string } | null) => {
        if (!active || !data?.ok || !data.imageUrl) return;
        setHeroImageUrl(data.imageUrl);
        setHeroImageError(false);
      })
      .catch(() => {
        // Keep default hero showcase asset when offline/unreachable
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLoginLink = (
    e: MouseEvent<HTMLAnchorElement>,
    loginPath: '/mechanic-login' | '/customer-login'
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    if (onNavigateLogin) {
      e.preventDefault();
      onNavigateLogin(loginPath);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100">
      {/* Public Top Bar — clean header with brand, language toggle, Install App, and theme toggle */}
      <header className="w-full border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <span className="text-lg font-extrabold tracking-tight text-[#065295] dark:text-[#5EA8EC] whitespace-nowrap shrink-0">
            KMS AUTO TRADERS
          </span>

          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle portal="home" compact />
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

            <div className="space-y-2 max-w-xl">
              <p className="text-xs sm:text-sm text-slate-100 font-medium leading-relaxed">
                Reliable Accounting, Administration &amp; Back-Office Support for Startups and Growing Businesses.
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-amber-300 font-semibold">
                <span className="flex items-center gap-1.5">Grow Your Business</span>
                <span className="flex items-center gap-1.5">Streamline Operations</span>
                <span className="flex items-center gap-1.5">Focus on Growth</span>
              </div>
            </div>

            <div className="shrink-0 w-full lg:w-auto flex justify-end">
              <span className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#F2C14E] hover:bg-amber-300 text-[#082B60] text-xs sm:text-sm font-extrabold shadow-md transition-all whitespace-nowrap cursor-pointer">
                Explore Premam Endeavor →
              </span>
            </div>
          </div>
        </a>
      </div>

      {/* Main Public Content — zero portal selection or login links */}
      <main className="flex-1">
        <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-10 lg:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            {/* Left Column: Preserved heading, description, and action buttons */}
            <section className="lg:col-span-7 space-y-6">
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
                  {t.homeHeroTag}
                </p>
              </div>
              <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[#065295] dark:text-[#5EA8EC] text-balance">
                KMS AUTO TRADERS
              </h1>
              <p className="text-base sm:text-lg font-semibold text-slate-700 dark:text-zinc-300">
                {t.homeHeroSubtitle}
              </p>
              <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-400 max-w-xl leading-relaxed">
                {t.homeHeroDesc}
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setEnquiryRequirement('');
                    setShowEnquiryModal(true);
                  }}
                  className="min-h-[48px] px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold inline-flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4" />
                  {t.homeSendEnquiry}
                </button>
                <a
                  href="/customer-login"
                  onClick={(e) => handleLoginLink(e, '/customer-login')}
                  className="min-h-[48px] px-5 rounded-xl bg-[#065295] hover:bg-[#05447c] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  {t.homeCustomerLogin}
                </a>
                <a
                  href="/mechanic-login"
                  onClick={(e) => handleLoginLink(e, '/mechanic-login')}
                  className="min-h-[48px] px-5 rounded-xl border border-[#065295] dark:border-[#5EA8EC] bg-white dark:bg-zinc-900 text-[#065295] dark:text-[#5EA8EC] hover:bg-blue-50 dark:hover:bg-zinc-800 text-sm font-bold inline-flex items-center gap-2 transition-colors"
                >
                  <Wrench className="w-4 h-4" />
                  {t.homeMechanicLogin}
                </a>
              </div>
            </section>

            {/* Right Column: Premium Two-Wheeler Spare Parts Visual Showcase */}
            <div className="lg:col-span-5 flex justify-center lg:justify-end">
              <div className="relative w-full max-w-lg lg:max-w-none group animate-kms-hero-showcase">
                {/* Soft KMS green ambient glow behind the banner container */}
                <div
                  aria-hidden="true"
                  className="absolute -inset-1.5 rounded-3xl bg-gradient-to-tr from-emerald-600/20 via-emerald-500/15 to-emerald-400/15 dark:from-emerald-500/20 dark:via-emerald-400/12 dark:to-emerald-600/10 blur-xl opacity-80 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
                />

                {/* Showcase card frame with animated soft green glow */}
                <div className="relative rounded-2xl overflow-hidden bg-white dark:bg-zinc-900 border border-emerald-500/25 dark:border-emerald-500/30 animate-kms-hero-glow">
                  {heroImageError ? (
                    <div className="w-full aspect-[4/3] bg-gradient-to-br from-slate-100 to-slate-200 dark:from-zinc-900 dark:to-zinc-800 flex flex-col items-center justify-center p-6 text-center">
                      <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mb-3 shadow-inner">
                        <Wrench className="w-8 h-8" />
                      </div>
                      <span className="text-sm font-bold text-slate-800 dark:text-zinc-200">
                        Genuine Two-Wheeler Spare Parts
                      </span>
                      <span className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                        Batteries · Lubricants · Tyres · Drive Kits
                      </span>
                    </div>
                  ) : (
                    <div className="relative overflow-hidden bg-white dark:bg-zinc-900">
                      <img
                        src={heroImageUrl}
                        width={heroImageUrl === DEFAULT_HERO_IMAGE_URL ? 1671 : undefined}
                        height={heroImageUrl === DEFAULT_HERO_IMAGE_URL ? 941 : undefined}
                        alt="KMS Auto Traders genuine two-wheeler spare parts showcase: Amaron Battery, Motul Oil, Castrol Oil, Shell Oil, CEAT and MRF Tyres, NGK Spark Plug, Brake Disc, Brake Pads, and Motorcycle Chain"
                        referrerPolicy="no-referrer"
                        onError={() => setHeroImageError(true)}
                        className="w-full h-auto object-contain object-center block mx-auto animate-kms-hero-zoom"
                        loading="eager"
                        decoding="async"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Owner-Controlled Special Offers Section (displays ONLY 2 selected active offers; hides section when none active) */}
        <PublicSpecialOffers
          onEnquireProduct={(productLabel) => {
            setEnquiryRequirement(productLabel);
            setShowEnquiryModal(true);
          }}
        />
      </main>

      <footer className="border-t border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-zinc-400">
          <span>{t.homeFooterNote}</span>
          <button
            type="button"
            onClick={() => {
              setEnquiryRequirement('');
              setShowEnquiryModal(true);
            }}
            className="text-emerald-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
          >
            {t.homeFooterEnquiry}
          </button>
        </div>
      </footer>
      <EmailLeadPopup />
      <CustomerEnquiryModal
        isOpen={showEnquiryModal}
        onClose={() => {
          setShowEnquiryModal(false);
          setEnquiryRequirement('');
        }}
        initialRequirement={enquiryRequirement}
      />
    </div>
  );
}
