import { useEffect } from 'react';

const RECENT_TRACK_KEY = new Map<string, number>();
const DEDUP_WINDOW_MS = 4000;

export function getAnonymousVisitorInfo(): { visitorHash: string; isReturning: boolean } {
  try {
    let visitorHash = localStorage.getItem('kms_visitor_hash');
    const isReturning = Boolean(visitorHash && /^[a-zA-Z0-9_-]{4,80}$/.test(visitorHash));
    if (!visitorHash || !/^[a-zA-Z0-9_-]{4,80}$/.test(visitorHash)) {
      const rand =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
          : Math.random().toString(36).substring(2, 14);
      visitorHash = `v_${rand}`;
      localStorage.setItem('kms_visitor_hash', visitorHash);
    }
    return { visitorHash, isReturning };
  } catch {
    return { visitorHash: 'anon', isReturning: false };
  }
}

export function detectTrafficSource(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const utmSource = (params.get('utm_source') || '').trim().toLowerCase();
    if (utmSource) {
      if (utmSource.includes('google')) return 'Google';
      if (utmSource.includes('facebook') || utmSource === 'fb') return 'Facebook';
      if (utmSource.includes('instagram') || utmSource === 'ig') return 'Instagram';
      if (utmSource.includes('whatsapp')) return 'WhatsApp';
      if (utmSource.includes('youtube')) return 'YouTube';
      return utmSource.slice(0, 40);
    }
    const ref = document.referrer;
    if (!ref) return 'Direct';
    const host = new URL(ref).hostname.toLowerCase();
    if (host === window.location.hostname.toLowerCase()) return 'Direct';
    if (host.includes('google.')) return 'Google';
    if (host.includes('facebook.') || host.includes('fb.')) return 'Facebook';
    if (host.includes('instagram.')) return 'Instagram';
    if (host.includes('whatsapp.')) return 'WhatsApp';
    if (host.includes('youtube.') || host.includes('youtu.be')) return 'YouTube';
    return host.slice(0, 60) || 'Referral';
  } catch {
    return 'Direct';
  }
}

export function detectDeviceType(): 'Mobile' | 'Desktop' | 'Tablet' {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/ipad|tablet/i.test(ua)) return 'Tablet';
  if (/mobile|android|iphone|ipod|phone/i.test(ua)) return 'Mobile';
  return 'Desktop';
}

export function trackVisitorEvent(opts: {
  path: string;
  productId?: string;
  productName?: string;
}): void {
  const key = `${opts.path}|${opts.productId || ''}`;
  const now = Date.now();
  const prev = RECENT_TRACK_KEY.get(key) || 0;
  if (now - prev < DEDUP_WINDOW_MS) return;
  RECENT_TRACK_KEY.set(key, now);

  const { visitorHash, isReturning } = getAnonymousVisitorInfo();
  const trafficSource = detectTrafficSource();
  const deviceType = detectDeviceType();

  fetch('/api/public/track-visit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      path: opts.path,
      productId: opts.productId,
      productName: opts.productName,
      trafficSource,
      deviceType,
      isReturning,
      visitorHash,
    }),
  }).catch(() => {
    // Silent failure so analytics never interferes with user flows
  });
}

export function useVisitorTracker(pagePath: string, productId?: string, productName?: string) {
  useEffect(() => {
    trackVisitorEvent({ path: pagePath, productId, productName });
  }, [pagePath, productId, productName]);
}
