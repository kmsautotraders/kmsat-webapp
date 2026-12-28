import { Calendar, ChevronLeft, ChevronRight, Clock, MessageSquare, Settings, Tag } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent } from 'react';
import type { PublicHomeOfferCard, PublicHomeOffersResponse } from '../types';
import { PORTAL_TEXT, usePortalLanguage } from '../utils/i18n';
import { ProductThumb } from './ProductThumb';

interface PublicSpecialOffersProps {
  onEnquireProduct: (productLabel: string) => void;
}

const KMS_ORIGINAL_LOGO_URL = '/src/assets/images/kms_auto_logo_1796019998166.jpg';

function getTodayIstDateString(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function getLimitedTimeLabel(expiryDate: string, todayIst: string): string {
  if (!expiryDate) return 'Limited-Time Offer';
  const startMs = Date.parse(`${todayIst}T00:00:00Z`);
  const endMs = Date.parse(`${expiryDate}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 'Limited-Time Offer';
  const diffDays = Math.round((endMs - startMs) / 86_400_000);
  if (diffDays <= 0) return 'Ends Today';
  if (diffDays === 1) return '1 Day Left';
  if (diffDays <= 7) return `${diffDays} Days Left`;
  return 'Limited-Time Offer';
}

export function PublicSpecialOffers({ onEnquireProduct }: PublicSpecialOffersProps) {
  const { lang } = usePortalLanguage('home');
  const t = PORTAL_TEXT[lang];

  const [loaded, setLoaded] = useState(false);
  const [rawOffers, setRawOffers] = useState<PublicHomeOfferCard[]>([]);
  const [todayIst, setTodayIst] = useState<string>(() => getTodayIstDateString());
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [logoError, setLogoError] = useState(false);

  const touchStartXRef = useRef<number | null>(null);
  const touchEndXRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function fetchOffers() {
      try {
        const res = await fetch('/api/public/home-offers', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Failed');
        const data = (await res.json()) as PublicHomeOffersResponse;
        if (!active) return;
        setTodayIst(getTodayIstDateString());
        const list = Array.isArray(data.offers) ? data.offers.slice(0, 2) : [];
        setRawOffers(list);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        if (active) setRawOffers([]);
      } finally {
        if (active) setLoaded(true);
      }
    }

    void fetchOffers();

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchOffers();
      }
    };
    // Periodically refresh date check so expired offers auto-hide if tab stays open past midnight IST
    const expiryCheckInterval = window.setInterval(() => {
      const nextIst = getTodayIstDateString();
      setTodayIst((prev) => (prev === nextIst ? prev : nextIst));
    }, 60_000);

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(expiryCheckInterval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, []);

  // Automatically hide expired or not-yet-started offers
  const offers = useMemo(
    () =>
      rawOffers.filter((offer) => {
        if (offer.startDate && todayIst < offer.startDate) return false;
        if (offer.expiryDate && todayIst > offer.expiryDate) return false;
        return true;
      }),
    [rawOffers, todayIst]
  );

  const totalOffers = offers.length;

  useEffect(() => {
    if (currentIndex >= totalOffers) {
      setCurrentIndex(0);
    }
  }, [currentIndex, totalOffers]);

  const handleNext = useCallback(() => {
    if (totalOffers <= 1) return;
    setCurrentIndex((prev) => (prev + 1) % totalOffers);
  }, [totalOffers]);

  const handlePrev = useCallback(() => {
    if (totalOffers <= 1) return;
    setCurrentIndex((prev) => (prev - 1 + totalOffers) % totalOffers);
  }, [totalOffers]);

  // Auto carousel effect
  useEffect(() => {
    if (totalOffers <= 1 || isPaused) return;
    const interval = window.setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % totalOffers);
    }, 4500);
    return () => window.clearInterval(interval);
  }, [totalOffers, isPaused]);

  // Touch handlers for swipe support
  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    setIsPaused(true);
    touchStartXRef.current = e.targetTouches[0]?.clientX ?? null;
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    touchEndXRef.current = e.targetTouches[0]?.clientX ?? null;
  };

  const handleTouchEnd = () => {
    if (touchStartXRef.current !== null && touchEndXRef.current !== null) {
      const diff = touchStartXRef.current - touchEndXRef.current;
      const threshold = 40;
      if (diff > threshold) {
        handleNext();
      } else if (diff < -threshold) {
        handlePrev();
      }
    }
    touchStartXRef.current = null;
    touchEndXRef.current = null;
  };

  if (!loaded || totalOffers === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="public-special-offers-heading"
      className="max-w-6xl w-full mx-auto px-4 sm:px-6 pb-14"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocusCapture={() => setIsPaused(true)}
      onBlurCapture={() => setIsPaused(false)}
    >
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-3xl p-5 sm:p-8 space-y-7 shadow-xl shadow-slate-200/50 dark:shadow-black/50 transition-all duration-300">
        {/* Header: Original logo ONLY (no text-based business name), green #16A34A title, exact description */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-100 dark:border-zinc-800 pb-5">
          <div className="flex items-start gap-4 animate-kms-fade-in">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-white border border-slate-200 dark:border-zinc-700 p-1.5 flex items-center justify-center overflow-hidden shadow-sm shrink-0">
              {logoError ? (
                <div className="w-full h-full rounded-xl bg-emerald-50 flex items-center justify-center text-[#16A34A]">
                  <Settings className="w-6 h-6" />
                </div>
              ) : (
                <img
                  src={KMS_ORIGINAL_LOGO_URL}
                  alt="KMS Auto Traders logo"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoError(true)}
                  className="w-full h-full object-contain rounded-xl"
                />
              )}
            </div>

            <div className="min-w-0">
              <h2
                id="public-special-offers-heading"
                className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#16A34A] leading-tight animate-kms-fade-in"
              >
                {t.specialOffersHeading}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-400 mt-1.5 leading-relaxed max-w-2xl">
                {t.specialOffersSub}
              </p>
            </div>
          </div>

          {totalOffers > 1 && (
            <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Previous offer"
                className="w-9 h-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 hover:border-[#16A34A] hover:text-[#16A34A] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-1.5 px-2">
                {offers.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    aria-label={`Go to slide ${idx + 1}`}
                    className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                      currentIndex === idx
                        ? 'w-6 bg-[#16A34A] shadow-xs shadow-green-500/40'
                        : 'w-2 bg-slate-300 dark:bg-zinc-700 hover:bg-slate-400'
                    }`}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Next offer"
                className="w-9 h-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 hover:border-[#16A34A] hover:text-[#16A34A] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Premium Showcase Cards */}
        <div
          className="relative overflow-hidden touch-pan-y"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div
            className={`grid grid-cols-1 ${
              totalOffers >= 2 ? 'md:grid-cols-2' : 'max-w-2xl mx-auto'
            } gap-6`}
          >
            {offers.map((offer, idx) => {
              const badgeText =
                offer.offerBadge && offer.offerBadge.trim().toLowerCase() !== 'special offer'
                  ? offer.offerBadge
                  : t.specialOffersDefaultBadge;
              const enquirySubject = offer.offerTitle
                ? `${offer.productName} (${offer.offerTitle})`
                : offer.productName;
              const isActive = totalOffers === 1 || currentIndex === idx;
              const hasOfferPrice = offer.offerPrice !== null && offer.offerPrice > 0;
              const hasOriginalMrp =
                hasOfferPrice &&
                offer.originalMrp !== null &&
                offer.originalMrp !== undefined &&
                offer.originalMrp > 0;
              const isDiscountedFromMrp =
                hasOriginalMrp && Number(offer.originalMrp) > Number(offer.offerPrice);
              const limitedTimeText = getLimitedTimeLabel(offer.expiryDate, todayIst);

              return (
                <article
                  key={offer.slot}
                  className={`group rounded-2xl border bg-gradient-to-br from-slate-50 to-white dark:from-zinc-950 dark:to-zinc-900/90 p-5 sm:p-6 flex flex-col sm:flex-row gap-5 transition-all duration-300 hover:-translate-y-1 animate-kms-card-in animate-kms-float animate-kms-glow ${
                    isActive
                      ? 'border-[#16A34A]/50 ring-1 ring-[#16A34A]/20 shadow-lg shadow-green-600/10'
                      : 'border-slate-200 dark:border-zinc-800 opacity-95 hover:opacity-100'
                  }`}
                  style={{ animationDelay: `${idx * 0.14}s` }}
                >
                  {/* Product Image with Smooth Zoom */}
                  <div className="w-full sm:w-40 h-44 sm:h-40 shrink-0 overflow-hidden rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 flex items-center justify-center p-2.5 shadow-inner relative">
                    <div className="w-full h-full transform transition-transform duration-500 ease-out group-hover:scale-110 flex items-center justify-center">
                      <ProductThumb
                        src={offer.imageUrl}
                        alt={offer.productName}
                        sizeClass="w-full h-full"
                        fit="contain"
                      />
                    </div>
                  </div>

                  {/* Product Details & Pricing */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-4">
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#16A34A] text-white text-[10px] font-extrabold uppercase tracking-wider shadow-xs">
                          <Tag className="w-3 h-3 shrink-0" />
                          {badgeText}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 text-[10px] font-bold">
                          <Clock className="w-3 h-3 shrink-0" />
                          {limitedTimeText}
                        </span>
                        {offer.discountText && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-[#16A34A] dark:text-[#22C55E] border border-[#16A34A]/30 text-[10px] font-extrabold">
                            {offer.discountText}
                          </span>
                        )}
                      </div>

                      <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                        {offer.productName}
                      </h3>

                      {(offer.brand || offer.category) && (
                        <div className="text-xs font-semibold text-[#065295] dark:text-[#5EA8EC]">
                          {offer.brand
                            ? `${t.specialOffersBrandLabel}: ${offer.brand}`
                            : offer.category}
                        </div>
                      )}

                      {offer.offerTitle && (
                        <div className="text-xs font-bold text-[#16A34A] dark:text-[#22C55E]">
                          {offer.offerTitle}
                        </div>
                      )}

                      {offer.offerDescription && (
                        <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed line-clamp-3">
                          {offer.offerDescription}
                        </p>
                      )}

                      {offer.expiryDate && (
                        <div className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400">
                          <Calendar className="w-3 h-3 shrink-0" />
                          <span>
                            {t.specialOffersValidTill}: {offer.expiryDate}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-200/80 dark:border-zinc-800 flex items-end justify-between gap-3">
                      {hasOfferPrice ? (
                        <div className="space-y-0.5">
                          <span className="block text-[10px] uppercase font-bold tracking-wide text-slate-500 dark:text-zinc-400">
                            {t.specialOffersPriceLabel}
                          </span>
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="text-xl font-black text-[#16A34A] dark:text-[#22C55E] tabular-nums">
                              ₹{Number(offer.offerPrice).toLocaleString('en-IN')}
                            </span>
                            {hasOriginalMrp && (
                              <span
                                className={`text-xs font-semibold text-slate-500 dark:text-zinc-400 tabular-nums ${
                                  isDiscountedFromMrp ? 'line-through' : ''
                                }`}
                              >
                                MRP ₹{Number(offer.originalMrp).toLocaleString('en-IN')}
                              </span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span />
                      )}

                      <button
                        type="button"
                        onClick={() => onEnquireProduct(enquirySubject)}
                        className="min-h-[40px] px-4 rounded-xl bg-[#065295] hover:bg-[#05447c] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-all shadow-md hover:shadow-lg cursor-pointer shrink-0"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        {t.specialOffersEnquire}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
