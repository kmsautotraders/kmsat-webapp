import { CheckCircle2, PhoneCall, Settings } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { PublicSpecialOfferCard, PublicSpecialOffersResponse } from '../types';
import { PORTAL_TEXT, usePortalLanguage } from '../utils/i18n';
import { parseSafeJson } from '../utils/safeApi';
import { ProductThumb } from './ProductThumb';

interface PublicSpecialOffersProps {
  onEnquireProduct?: (productLabel: string) => void;
}

const KMS_ORIGINAL_LOGO_URL = '/src/assets/images/kms_auto_logo_1796019998166.jpg';

function normalizeIndianMobileInput(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

interface CardFormState {
  mobile: string;
  submitting: boolean;
  successMessage: string;
  errorMessage: string;
}

const INITIAL_CARD_STATE: CardFormState = {
  mobile: '',
  submitting: false,
  successMessage: '',
  errorMessage: '',
};

export function PublicSpecialOffers(_props: PublicSpecialOffersProps) {
  const { lang } = usePortalLanguage('home');
  const t = PORTAL_TEXT[lang];

  const [loaded, setLoaded] = useState(false);
  const [offers, setOffers] = useState<PublicSpecialOfferCard[]>([]);
  const [logoError, setLogoError] = useState(false);
  const [cardStates, setCardStates] = useState<Record<string, CardFormState>>({});

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function fetchOffers() {
      try {
        const res = await fetch('/api/public/special-offers', {
          cache: 'no-store',
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        const data = await parseSafeJson<PublicSpecialOffersResponse & { error?: string }>(res);
        if (!res.ok || !data.ok) throw new Error(data.error || 'Failed');
        if (!active) return;
        const list = Array.isArray(data.offers) ? data.offers : [];
        setOffers(list);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        if (active) setOffers([]);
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
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      active = false;
      controller.abort();
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, []);

  const updateCardState = (offerId: string, patch: Partial<CardFormState>) => {
    setCardStates((prev) => ({
      ...prev,
      [offerId]: {
        ...(prev[offerId] || INITIAL_CARD_STATE),
        ...patch,
      },
    }));
  };

  const handleSubmit = async (e: FormEvent, offer: PublicSpecialOfferCard) => {
    e.preventDefault();
    const state = cardStates[offer.offerId] || INITIAL_CARD_STATE;
    if (state.submitting) return;

    const normalizedMobile = normalizeIndianMobileInput(state.mobile);
    if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
      updateCardState(offer.offerId, {
        errorMessage: 'Please enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.',
        successMessage: '',
      });
      return;
    }

    updateCardState(offer.offerId, {
      submitting: true,
      errorMessage: '',
      successMessage: '',
    });

    try {
      const res = await fetch('/api/public/special-offers/enquire', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          offerId: offer.offerId,
          mobile: normalizedMobile,
        }),
      });
      const data = await parseSafeJson<{
        ok?: boolean;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to submit callback request. Please try again.');
      }

      updateCardState(offer.offerId, {
        mobile: '',
        submitting: false,
        errorMessage: '',
        successMessage: data.message || 'Thank you! KMS Auto Traders will contact you shortly.',
      });
    } catch (err) {
      updateCardState(offer.offerId, {
        submitting: false,
        successMessage: '',
        errorMessage:
          err instanceof Error ? err.message : 'Unable to submit callback request. Please try again.',
      });
    }
  };

  if (!loaded || offers.length === 0) {
    return null;
  }

  const gridClass =
    offers.length === 1
      ? 'grid grid-cols-1 max-w-md mx-auto gap-6'
      : offers.length === 2
      ? 'grid grid-cols-1 md:grid-cols-2 max-w-4xl mx-auto gap-6'
      : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6';

  return (
    <section
      aria-labelledby="public-special-offers-heading"
      className="max-w-6xl w-full mx-auto px-4 sm:px-6 pb-14"
    >
      <div className="bg-white dark:bg-zinc-900 border-2 border-[#065295]/15 dark:border-zinc-800 rounded-3xl overflow-hidden shadow-xl shadow-slate-200/60 dark:shadow-black/50">
        {/* Navy Blue + White + Green Showcase Banner Header */}
        <div className="bg-gradient-to-r from-[#065295] via-[#07447c] to-[#065295] px-5 py-6 sm:px-8 sm:py-7 text-white">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white p-1.5 flex items-center justify-center overflow-hidden shadow-md shrink-0 border-2 border-[#16A34A]/60">
              {logoError ? (
                <div className="w-full h-full rounded-xl bg-emerald-50 flex items-center justify-center text-[#16A34A]">
                  <Settings className="w-7 h-7" />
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

            <div className="min-w-0 space-y-1">
              <div className="h-1 w-12 rounded-full bg-[#16A34A]" aria-hidden="true" />
              <h2
                id="public-special-offers-heading"
                className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white leading-tight"
              >
                {t.specialOffersHeading}
              </h2>
              <p className="text-xs sm:text-sm text-sky-100 leading-relaxed max-w-2xl">
                {t.specialOffersSub}
              </p>
            </div>
          </div>
        </div>

        {/* Clean Product Image + Name + Mobile Call Back Cards (Zero Pricing / Zero Stock Info) */}
        <div className="p-5 sm:p-8 bg-slate-50/70 dark:bg-zinc-950/60">
          <div className={gridClass}>
            {offers.map((offer) => {
              const formState = cardStates[offer.offerId] || INITIAL_CARD_STATE;
              return (
                <article
                  key={offer.offerId}
                  className="group rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 flex flex-col justify-between gap-4 shadow-sm hover:shadow-md hover:border-[#16A34A]/50 transition-all duration-200"
                >
                  <div className="space-y-4">
                    <div className="w-full h-48 rounded-xl bg-white dark:bg-zinc-950 border border-slate-100 dark:border-zinc-800 flex items-center justify-center p-3 overflow-hidden">
                      <ProductThumb
                        src={offer.imageUrl}
                        alt={offer.productName}
                        sizeClass="w-full h-full"
                        fit="contain"
                      />
                    </div>

                    <h3 className="text-base sm:text-lg font-extrabold text-[#065295] dark:text-white leading-snug text-center sm:text-left">
                      {offer.productName}
                    </h3>
                  </div>

                  <form onSubmit={(e) => void handleSubmit(e, offer)} className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-zinc-800">
                    <label
                      htmlFor={`special-offer-mobile-${offer.offerId}`}
                      className="block text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-zinc-400"
                    >
                      Mobile Number
                    </label>
                    <input
                      id={`special-offer-mobile-${offer.offerId}`}
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel"
                      maxLength={14}
                      disabled={formState.submitting}
                      value={formState.mobile}
                      onChange={(e) =>
                        updateCardState(offer.offerId, {
                          mobile: e.target.value,
                          errorMessage: '',
                          successMessage: '',
                        })
                      }
                      placeholder="Enter 10-digit mobile number"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#16A34A]/40 focus:border-[#16A34A] tabular-nums"
                    />

                    <button
                      type="submit"
                      disabled={formState.submitting}
                      className="w-full min-h-[44px] px-4 rounded-xl bg-[#16A34A] hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                    >
                      <PhoneCall className="w-4 h-4 shrink-0" />
                      {formState.submitting ? 'Submitting...' : 'Request a Call Back'}
                    </button>

                    {formState.successMessage && (
                      <div
                        role="status"
                        className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-start gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A]" />
                        <span>{formState.successMessage}</span>
                      </div>
                    )}

                    {formState.errorMessage && (
                      <div
                        role="alert"
                        className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300"
                      >
                        {formState.errorMessage}
                      </div>
                    )}
                  </form>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
