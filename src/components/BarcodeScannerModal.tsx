import { Camera, Keyboard, ScanLine, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { normalizeSerialNumber } from '../utils/batterySerials';

interface BarcodeScannerModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  onDetected: (code: string) => void;
  onClose: () => void;
}

interface BarcodeDetectorInstance {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
}

export function BarcodeScannerModal({
  open,
  title = 'Scan Battery Barcode / QR',
  subtitle = 'Point camera at barcode/QR or scan with a USB/Bluetooth barcode gun.',
  onDetected,
  onClose,
}: BarcodeScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastCodeRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const manualInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [detectorSupported, setDetectorSupported] = useState(true);
  const [manualValue, setManualValue] = useState('');

  useEffect(() => {
    if (!open) {
      setManualValue('');
      setCameraError(null);
      setCameraReady(false);
      return;
    }

    let cancelled = false;

    const stopCamera = () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
    };

    const startScanner = async () => {
      const win = window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor };
      const DetectorCtor = win.BarcodeDetector;
      const hasMedia = Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

      if (!DetectorCtor) {
        setDetectorSupported(false);
      } else {
        setDetectorSupported(true);
      }

      if (!hasMedia) {
        setCameraError('Camera stream unavailable on this device/browser. Use a USB scanner or type below.');
        window.setTimeout(() => manualInputRef.current?.focus(), 60);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);

        if (DetectorCtor && videoRef.current) {
          const detector = new DetectorCtor({
            formats: [
              'qr_code',
              'code_128',
              'code_39',
              'code_93',
              'ean_13',
              'ean_8',
              'upc_a',
              'upc_e',
              'itf',
              'codabar',
              'data_matrix',
            ],
          });

          timerRef.current = window.setInterval(async () => {
            const vid = videoRef.current;
            if (!vid || vid.readyState < 2) return;
            try {
              const results = await detector.detect(vid);
              if (results && results.length > 0) {
                const raw = normalizeSerialNumber(results[0]?.rawValue || '');
                if (!raw) return;
                const now = Date.now();
                if (lastCodeRef.current.code === raw && now - lastCodeRef.current.at < 1400) {
                  return;
                }
                lastCodeRef.current = { code: raw, at: now };
                onDetected(raw);
              }
            } catch {
              // Ignore transient frame decode errors
            }
          }, 260);
        }
      } catch (err) {
        if (!cancelled) {
          setCameraError(
            err instanceof Error
              ? `Camera permission/stream unavailable (${err.message}). Scan with USB/Bluetooth gun or type below.`
              : 'Unable to open camera. Scan with USB/Bluetooth gun or type below.'
          );
          window.setTimeout(() => manualInputRef.current?.focus(), 60);
        }
      }
    };

    void startScanner();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, onDetected]);

  if (!open) return null;

  function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = normalizeSerialNumber(manualValue);
    if (!cleaned) return;
    onDetected(cleaned);
    setManualValue('');
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 no-print">
      <div className="w-full max-w-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ScanLine className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              {title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-zinc-700 flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-video flex items-center justify-center border border-slate-800">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraReady ? 'opacity-100' : 'opacity-0'}`}
            />
            {!cameraReady && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 text-xs gap-2 p-4 text-center">
                <Camera className="w-6 h-6 text-emerald-400" />
                <span>Starting camera preview...</span>
              </div>
            )}
            {cameraReady && !detectorSupported && (
              <div className="absolute bottom-2 inset-x-2 rounded-lg bg-slate-950/85 text-amber-200 px-3 py-2 text-[11px]">
                Live auto-decode is unavailable in this browser. Point scanner gun or enter code below.
              </div>
            )}
            {cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-200 text-xs gap-2 p-4 text-center">
                <Keyboard className="w-6 h-6 text-amber-400" />
                <span>{cameraError}</span>
              </div>
            )}
            {cameraReady && detectorSupported && (
              <div className="pointer-events-none absolute inset-6 border-2 border-emerald-400/70 rounded-xl" />
            )}
          </div>

          <form onSubmit={handleManualSubmit} className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
              Hardware Scanner Input / Quick Entry (press Enter)
            </label>
            <div className="flex gap-2">
              <input
                ref={manualInputRef}
                type="text"
                value={manualValue}
                onChange={(e) => setManualValue(e.target.value)}
                placeholder="Scan or type serial e.g. AMR-2026-001"
                className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="submit"
                className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
              >
                Use Code
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
