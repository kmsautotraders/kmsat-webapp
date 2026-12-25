export const PRICE_SYNC_CHANNEL = 'kms_erp_pricing_sync';
export const PRICE_SYNC_STORAGE_KEY = 'kms_erp_last_price_approval';

export interface PriceApprovalBroadcastPayload {
  pricingVersion: number;
  lastPriceUpdatedAt: string;
  source?: string;
}

export function broadcastPriceApproval(pricingVersion: number, lastPriceUpdatedAt: string, source = 'owner'): void {
  if (typeof window === 'undefined') return;
  const payload: PriceApprovalBroadcastPayload = {
    pricingVersion: Math.max(1, Number(pricingVersion || 1)),
    lastPriceUpdatedAt: lastPriceUpdatedAt || new Date().toISOString(),
    source,
  };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(PRICE_SYNC_CHANNEL);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel restriction in older browsers
  }
  try {
    window.localStorage.setItem(PRICE_SYNC_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function subscribePriceApproval(
  onApproval: (payload: PriceApprovalBroadcastPayload) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  let ch: BroadcastChannel | null = null;
  const handlePayload = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const obj = raw as Record<string, unknown>;
    const ver = Number(obj.pricingVersion || 0);
    if (!Number.isFinite(ver) || ver <= 0) return;
    onApproval({
      pricingVersion: ver,
      lastPriceUpdatedAt: String(obj.lastPriceUpdatedAt || new Date().toISOString()),
      source: typeof obj.source === 'string' ? obj.source : undefined,
    });
  };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(PRICE_SYNC_CHANNEL);
      ch.onmessage = (ev) => handlePayload(ev.data);
    }
  } catch {
    ch = null;
  }

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== PRICE_SYNC_STORAGE_KEY || !ev.newValue) return;
    try {
      handlePayload(JSON.parse(ev.newValue));
    } catch {
      // Ignore malformed storage payload
    }
  };
  window.addEventListener('storage', onStorage);

  return () => {
    window.removeEventListener('storage', onStorage);
    if (ch) {
      try {
        ch.close();
      } catch {
        // Ignore
      }
    }
  };
}
