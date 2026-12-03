import {
  CheckCircle2,
  Download,
  MoreVertical,
  PlusSquare,
  Settings,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

const KMS_LOGO_SRC = '/src/assets/images/kms_auto_logo_1796019998166.jpg';

function KMSBrandBadge() {
  const [logoError, setLogoError] = useState(false);

  return (
    <div className="w-12 h-12 rounded-xl bg-white border border-white/20 p-1 flex items-center justify-center overflow-hidden shrink-0 shadow-sm">
      {logoError ? (
        <Settings className="w-6 h-6 text-[#065295]" />
      ) : (
        <img
          src={KMS_LOGO_SRC}
          alt="KMS Auto Traders logo"
          referrerPolicy="no-referrer"
          onError={() => setLogoError(true)}
          className="w-full h-full object-contain rounded-lg"
        />
      )}
    </div>
  );
}

interface IOSAddToHomeStepsProps {
  isIPad: boolean;
  isIOSSafari: boolean;
  isInAppBrowser: boolean;
  highlighted?: boolean;
}

function IOSAddToHomeSteps({
  isIPad,
  isIOSSafari,
  isInAppBrowser,
  highlighted = false,
}: IOSAddToHomeStepsProps) {
  const deviceLabel = isIPad ? 'iPad' : 'iPhone';
  const sharePositionHint = isIPad ? 'top-right toolbar' : 'bottom toolbar';

  return (
    <div className="space-y-3 text-xs text-slate-700 dark:text-zinc-300">
      {(isInAppBrowser || !isIOSSafari) && (
        <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 leading-relaxed">
          {isInAppBrowser ? (
            <>
              <strong>Opened inside an in-app browser?</strong> Tap the browser menu and select{' '}
              <strong>Open in Safari</strong> on your {deviceLabel} first.
            </>
          ) : (
            <>
              <strong>Using another browser on {deviceLabel}?</strong> Open this page in{' '}
              <strong>Safari</strong> so <strong>Add to Home Screen</strong> is available.
            </>
          )}
        </div>
      )}

      <div
        className={`p-3.5 rounded-xl border space-y-2.5 transition-colors ${
          highlighted
            ? 'border-emerald-600 dark:border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
            : 'border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950'
        }`}
      >
        <div className="font-bold text-[#065295] dark:text-[#5EA8EC] flex items-center gap-1.5">
          <Share className="w-3.5 h-3.5 shrink-0" />
          Simple Add to Home Screen ({deviceLabel} Safari)
        </div>
        <ol className="space-y-2 text-slate-700 dark:text-zinc-300">
          <li className="flex items-start gap-2">
            <span className="w-5 h-5 rounded-full bg-[#065295] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
              1
            </span>
            <span>
              Tap the <Share className="w-3.5 h-3.5 inline-block mx-0.5 text-[#065295] dark:text-[#5EA8EC]" />{' '}
              <strong>Share</strong> button in Safari&apos;s {sharePositionHint}.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span className="w-5 h-5 rounded-full bg-[#065295] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
              2
            </span>
            <span>
              Scroll down and tap <PlusSquare className="w-3.5 h-3.5 inline-block mx-0.5 text-emerald-700 dark:text-emerald-400" />{' '}
              <strong>Add to Home Screen</strong>.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span className="w-5 h-5 rounded-full bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
              3
            </span>
            <span>
              Tap <strong>Add</strong> — <strong>KMS Auto</strong> launches full-screen from your Home Screen.
            </span>
          </li>
        </ol>
      </div>
    </div>
  );
}

interface InstallModalDialogProps {
  isOpen: boolean;
  onCloseMaybeLater: () => void;
  isIOS: boolean;
  isIPad: boolean;
  isAndroid: boolean;
  isIOSSafari: boolean;
  isInAppBrowser: boolean;
  isInstallable: boolean;
  onNativeInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  onMarkInstalled: () => void;
}

function InstallModalDialog({
  isOpen,
  onCloseMaybeLater,
  isIOS,
  isIPad,
  isAndroid,
  isIOSSafari,
  isInAppBrowser,
  isInstallable,
  onNativeInstall,
  onMarkInstalled,
}: InstallModalDialogProps) {
  const [installing, setInstalling] = useState(false);
  const [showAndroidManual, setShowAndroidManual] = useState(false);
  const [iosGuideConfirmed, setIosGuideConfirmed] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setShowAndroidManual(false);
      setIosGuideConfirmed(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const platformSubtitle = isIPad
    ? 'Add to iPad Home Screen · Standalone App'
    : isIOS
      ? 'Add to iPhone Home Screen · Standalone App'
      : isAndroid
        ? 'Android App Ready · Fast & Full Screen'
        : 'Install on Your Device · Standalone App';

  async function handleInstallNowClick() {
    if (isIOS) {
      setIosGuideConfirmed(true);
      return;
    }

    if (isInstallable) {
      setInstalling(true);
      try {
        const outcome = await onNativeInstall();
        if (outcome === 'unavailable') {
          setShowAndroidManual(true);
        }
      } finally {
        setInstalling(false);
      }
      return;
    }

    setShowAndroidManual(true);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kms-pwa-install-title"
    >
      <div className="w-full max-w-md rounded-2xl overflow-hidden border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl">
        {/* Branded KMS Auto Traders Header */}
        <div className="bg-[#065295] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <KMSBrandBadge />
            <div className="min-w-0">
              <h3 id="kms-pwa-install-title" className="text-base font-extrabold tracking-tight truncate">
                Install KMS Auto App
              </h3>
              <p className="text-xs text-blue-100 truncate">{platformSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMaybeLater}
            aria-label="Maybe later"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {isIOS ? (
            <IOSAddToHomeSteps
              isIPad={isIPad}
              isIOSSafari={isIOSSafari}
              isInAppBrowser={isInAppBrowser}
              highlighted={iosGuideConfirmed}
            />
          ) : (
            <div className="space-y-3 text-xs text-slate-700 dark:text-zinc-300">
              {isInAppBrowser && (
                <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 leading-relaxed">
                  <strong>Opened inside WhatsApp?</strong> Tap the <strong>⋮</strong> menu at the top right and choose{' '}
                  <strong>Open in Chrome</strong> to install the app.
                </div>
              )}

              <p className="text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">
                Add <strong>KMS AUTO TRADERS</strong> to your Home Screen for one-tap access to live spare parts stock, pricing, and orders without browser bars.
              </p>

              {(showAndroidManual || !isInstallable) && (
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 space-y-1.5">
                  <div className="font-bold text-[#065295] dark:text-[#5EA8EC] flex items-center gap-1.5">
                    <MoreVertical className="w-3.5 h-3.5" />
                    {isAndroid ? 'Android Chrome Steps' : 'Browser Install Steps'}
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-slate-600 dark:text-zinc-400">
                    <li>
                      Tap the <strong>⋮</strong> menu at the top-right corner of your browser.
                    </li>
                    <li>
                      Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                    </li>
                    <li>
                      Confirm <strong>Install</strong> to open KMS Auto in standalone app mode.
                    </li>
                  </ol>
                </div>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onCloseMaybeLater}
              className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 text-xs font-bold transition-colors cursor-pointer"
            >
              Maybe Later
            </button>

            {isIOS && iosGuideConfirmed ? (
              <button
                type="button"
                onClick={onMarkInstalled}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Added to Home Screen
              </button>
            ) : (
              <button
                type="button"
                disabled={installing}
                onClick={handleInstallNowClick}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                {installing ? 'Opening Prompt...' : 'Install Now'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface PWAInstallAutoPopupProps {
  disabled?: boolean;
}

export function PWAInstallAutoPopup({ disabled = false }: PWAInstallAutoPopupProps) {
  const {
    isAutoEligible,
    isInstalled,
    isStandalone,
    isIOS,
    isIPad,
    isAndroid,
    isIOSSafari,
    isInAppBrowser,
    isInstallable,
    install,
    markInstalled,
    dismissAutoPrompt,
  } = usePWAInstall();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (disabled || isStandalone || isInstalled || !isAutoEligible) {
      setOpen(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setOpen(true);
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [disabled, isStandalone, isInstalled, isAutoEligible]);

  if (disabled || isStandalone || isInstalled || !open) {
    return null;
  }

  return (
    <InstallModalDialog
      isOpen={open}
      onCloseMaybeLater={() => {
        dismissAutoPrompt();
        setOpen(false);
      }}
      isIOS={isIOS}
      isIPad={isIPad}
      isAndroid={isAndroid}
      isIOSSafari={isIOSSafari}
      isInAppBrowser={isInAppBrowser}
      isInstallable={isInstallable}
      onNativeInstall={async () => {
        const res = await install();
        if (res === 'accepted' || res === 'dismissed') {
          setOpen(false);
        }
        return res;
      }}
      onMarkInstalled={() => {
        markInstalled();
        setOpen(false);
      }}
    />
  );
}

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const {
    isInstallable,
    isInstalled,
    isStandalone,
    isIOS,
    isIPad,
    isAndroid,
    isIOSSafari,
    isInAppBrowser,
    install,
    markInstalled,
  } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Never show when already running standalone or when installed and no active reinstall prompt exists
  if (isStandalone || (isInstalled && !isInstallable)) {
    return null;
  }

  async function handleClick() {
    if (isInstallable) {
      const outcome = await install();
      if (outcome !== 'unavailable') return;
    }
    setShowGuide(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`${
          compact ? 'min-h-[38px] px-3 text-xs' : 'min-h-[42px] px-3.5 text-xs sm:text-sm'
        } rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{compact ? 'Install App' : 'Install Phone App'}</span>
      </button>

      <InstallModalDialog
        isOpen={showGuide}
        onCloseMaybeLater={() => setShowGuide(false)}
        isIOS={isIOS}
        isIPad={isIPad}
        isAndroid={isAndroid}
        isIOSSafari={isIOSSafari}
        isInAppBrowser={isInAppBrowser}
        isInstallable={isInstallable}
        onNativeInstall={async () => {
          const outcome = await install();
          if (outcome === 'accepted' || outcome === 'dismissed') {
            setShowGuide(false);
          }
          return outcome;
        }}
        onMarkInstalled={() => {
          markInstalled();
          setShowGuide(false);
        }}
      />
    </>
  );
}

interface PWAInstallBannerProps {
  portalLabel: string;
}

export function PWAInstallBanner({ portalLabel }: PWAInstallBannerProps) {
  const {
    isInstallable,
    isInstalled,
    isStandalone,
    isIOS,
    isIPad,
    isAndroid,
    isIOSSafari,
    isInAppBrowser,
    install,
    markInstalled,
    dismissAutoPrompt,
  } = usePWAInstall();
  const [dismissed, setDismissed] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  if (isStandalone || (isInstalled && !isInstallable) || dismissed) {
    return null;
  }

  async function handleInstallClick() {
    if (isInstallable) {
      const outcome = await install();
      if (outcome !== 'unavailable') return;
    }
    setShowGuide(true);
  }

  return (
    <>
      <section className="rounded-2xl border border-[#065295]/20 dark:border-[#5EA8EC]/30 bg-white dark:bg-zinc-900 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#065295] text-white flex items-center justify-center shrink-0 mt-0.5">
            <Smartphone className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-[#065295] dark:text-[#5EA8EC]">
              Install KMS Auto ({portalLabel}) on Your {isIPad ? 'iPad' : isIOS ? 'iPhone' : 'Phone'}
            </div>
            <p className="text-xs text-slate-600 dark:text-zinc-300 mt-0.5">
              {isInAppBrowser
                ? 'Opened from WhatsApp? Open in Chrome (Android) or Safari (iPhone/iPad), then tap Install App.'
                : 'Add to your Home Screen to open directly in standalone app mode.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={handleInstallClick}
            className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Install Now
          </button>
          <button
            type="button"
            onClick={() => {
              dismissAutoPrompt();
              setDismissed(true);
            }}
            aria-label="Maybe later"
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
          >
            Maybe Later
          </button>
        </div>
      </section>

      <InstallModalDialog
        isOpen={showGuide}
        onCloseMaybeLater={() => setShowGuide(false)}
        isIOS={isIOS}
        isIPad={isIPad}
        isAndroid={isAndroid}
        isIOSSafari={isIOSSafari}
        isInAppBrowser={isInAppBrowser}
        isInstallable={isInstallable}
        onNativeInstall={async () => {
          const outcome = await install();
          if (outcome === 'accepted' || outcome === 'dismissed') {
            setShowGuide(false);
          }
          return outcome;
        }}
        onMarkInstalled={() => {
          markInstalled();
          setShowGuide(false);
        }}
      />
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border border-amber-600 bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Offline Mode — Reconnect for live stock &amp; ledger sync</span>
    </div>
  );
}
