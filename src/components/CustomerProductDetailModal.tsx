import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Maximize2,
  Minus,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { CustomerProduct } from '../types';
import { formatInr } from '../utils/currency';
import { useProductImageLoader } from './ProductThumb';

interface CustomerProductDetailModalProps {
  product: CustomerProduct | null;
  qty: number;
  onUpdateQty: (product: CustomerProduct, nextQty: number) => void;
  onClose: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.5;

export function CustomerProductDetailModal({
  product,
  qty,
  onUpdateQty,
  onClose,
}: CustomerProductDetailModalProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const movedRef = useRef(false);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const {
    activeSrc,
    hasSource,
    isLoading,
    isFailed,
    handleLoad,
    handleError,
    retry,
  } = useProductImageLoader(product?.imageUrl);

  // Reset zoom and pan whenever the selected product changes
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
    dragStartRef.current = null;
  }, [product?.productId, product?.imageUrl]);

  // Escape key closes the large view & lock background scroll while open
  useEffect(() => {
    if (!product) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [product, onClose]);

  if (!product) return null;

  const isOut = product.availabilityStatus === 'Out of Stock' || product.availableQty <= 0;
  const isLow = product.availabilityStatus === 'Low Stock';
  const hasMrpSavings = product.mrp > product.retailPrice && product.mrp > 0;
  const savingsAmount = hasMrpSavings ? product.mrp - product.retailPrice : 0;
  const savingsPercent = hasMrpSavings
    ? Math.round((savingsAmount / product.mrp) * 100)
    : 0;

  const clampPan = (nextX: number, nextY: number, currentZoom: number) => {
    if (currentZoom <= 1) return { x: 0, y: 0 };
    const rect = stageRef.current?.getBoundingClientRect();
    const maxX = rect ? (rect.width * (currentZoom - 1)) / 2 : 160;
    const maxY = rect ? (rect.height * (currentZoom - 1)) / 2 : 160;
    return {
      x: Math.max(-maxX, Math.min(maxX, nextX)),
      y: Math.max(-maxY, Math.min(maxY, nextY)),
    };
  };

  const applyZoom = (nextZoomRaw: number) => {
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(nextZoomRaw.toFixed(2))));
    setZoom(nextZoom);
    if (nextZoom <= 1) {
      setPan({ x: 0, y: 0 });
    } else {
      setPan((prev) => clampPan(prev.x, prev.y, nextZoom));
    }
  };

  const handleZoomIn = () => applyZoom(zoom + ZOOM_STEP);
  const handleZoomOut = () => applyZoom(zoom - ZOOM_STEP);
  const handleResetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!activeSrc) return;
    movedRef.current = false;
    if (zoom > 1) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDragging(true);
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current || zoom <= 1) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      movedRef.current = true;
    }
    setPan(clampPan(dragStartRef.current.panX + dx, dragStartRef.current.panY + dy, zoom));
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const handleImageTap = () => {
    if (!activeSrc || movedRef.current) return;
    if (zoom === 1) {
      applyZoom(2);
    } else {
      handleResetZoom();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-product-detail-title"
      className="fixed inset-0 z-50 overflow-y-auto bg-[#043666] dark:bg-zinc-950 text-slate-900 dark:text-zinc-100"
      style={{
        backgroundImage:
          'radial-gradient(circle at 12% 14%, rgba(16, 185, 129, 0.20) 0%, transparent 42%), radial-gradient(circle at 88% 82%, rgba(255, 255, 255, 0.12) 0%, transparent 44%), repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.04) 0px, rgba(255, 255, 255, 0.04) 1px, transparent 1px, transparent 28px)',
      }}
    >
      {/* Top Navy Navigation Bar with Clear Back Button */}
      <div className="sticky top-0 z-30 bg-[#065295]/95 dark:bg-zinc-900/95 backdrop-blur-md border-b border-white/15 dark:border-zinc-800 shadow-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-[60px] py-2 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl bg-white text-[#065295] hover:bg-emerald-50 font-bold text-sm inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Products</span>
          </button>

          <div className="text-right min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300 truncate">
              KMS Auto Traders · Customer Catalog
            </div>
            <div className="text-xs font-mono text-white/90 truncate">
              SKU: {product.sku}
            </div>
          </div>
        </div>
      </div>

      {/* Main Responsive Product Showcase */}
      <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-8 pb-28 sm:pb-10">
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-white/25 dark:border-zinc-800 shadow-2xl overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Left Column: Large Product Image with Interactive Zoom */}
            <div className="lg:col-span-7 bg-gradient-to-b from-slate-50 via-white to-emerald-50/40 dark:from-zinc-950 dark:via-zinc-900 dark:to-zinc-900 p-4 sm:p-6 lg:p-8 flex flex-col gap-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-zinc-800">
              <div
                ref={stageRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onClick={handleImageTap}
                className={`relative w-full aspect-square sm:aspect-[4/3] rounded-2xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 overflow-hidden flex items-center justify-center select-none ${
                  activeSrc
                    ? zoom > 1
                      ? isDragging
                        ? 'cursor-grabbing touch-none'
                        : 'cursor-grab touch-none'
                      : 'cursor-zoom-in'
                    : ''
                }`}
              >
                {activeSrc ? (
                  <>
                    <img
                      key={activeSrc}
                      src={activeSrc}
                      alt={product.productName}
                      loading="eager"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      draggable={false}
                      onLoad={handleLoad}
                      onError={handleError}
                      style={{
                        transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                      }}
                      className={`w-full h-full object-contain p-4 sm:p-6 ${
                        isDragging ? '' : 'transition-transform duration-200 ease-out'
                      } ${isLoading ? 'opacity-0' : 'opacity-100'}`}
                    />
                    {isLoading && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-500 dark:text-zinc-400">
                        <Loader2 className="w-7 h-7 animate-spin text-[#065295] dark:text-sky-400" />
                        <span>Loading product photo...</span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center text-center px-6 py-12 text-slate-400 dark:text-zinc-500 space-y-3">
                    <div className="w-20 h-20 rounded-2xl bg-slate-100 dark:bg-zinc-800 flex items-center justify-center">
                      <Package className="w-10 h-10 text-[#065295]/70 dark:text-sky-400" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-slate-600 dark:text-zinc-300">
                        Product photo unavailable
                      </p>
                      <p className="text-xs font-mono text-slate-400 dark:text-zinc-500">
                        {product.sku}
                      </p>
                      {hasSource && isFailed && (
                        <p className="text-[11px] text-slate-500 dark:text-zinc-400 max-w-xs mx-auto pt-1">
                          Ensure the Google Drive file permission is set to &ldquo;Anyone with the link&rdquo; or deploy the latest Apps Script template.
                        </p>
                      )}
                    </div>
                    {hasSource && isFailed && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          retry();
                        }}
                        className="min-h-[40px] px-4 rounded-xl border border-[#065295]/30 text-[#065295] dark:text-sky-400 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Retry Photo</span>
                      </button>
                    )}
                  </div>
                )}

                {activeSrc && !isLoading && (
                  <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex items-center justify-between text-[11px] font-semibold">
                    <span className="px-2.5 py-1 rounded-lg bg-[#065295]/90 text-white shadow-sm">
                      {zoom > 1 ? 'Drag to inspect · Tap to reset' : 'Tap image to zoom 2×'}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-white/95 dark:bg-zinc-900/95 text-slate-800 dark:text-zinc-200 border border-slate-200 dark:border-zinc-700 font-mono tabular-nums shadow-sm">
                      {Math.round(zoom * 100)}%
                    </span>
                  </div>
                )}
              </div>

              {/* Zoom Controls Toolbar */}
              {activeSrc && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl p-2.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleZoomOut}
                      disabled={zoom <= MIN_ZOOM}
                      aria-label="Zoom out product image"
                      className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer"
                    >
                      <ZoomOut className="w-4 h-4" />
                      <span className="hidden sm:inline">Zoom Out</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleZoomIn}
                      disabled={zoom >= MAX_ZOOM}
                      aria-label="Zoom in product image"
                      className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#065295] hover:bg-[#05447c] text-white disabled:opacity-40 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer"
                    >
                      <ZoomIn className="w-4 h-4" />
                      <span>Zoom In</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => applyZoom(zoom >= 2 ? 1 : 2)}
                      aria-label="Toggle 2x magnification"
                      className="min-h-[44px] px-3 rounded-xl border border-emerald-700/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>{zoom >= 2 ? '1× Fit' : '2× Zoom'}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleResetZoom}
                    disabled={zoom === 1 && pan.x === 0 && pan.y === 0}
                    className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                </div>
              )}
            </div>

            {/* Right Column: Complete Product Specs, Retail Price, MRP, Stock & Order Qty */}
            <div className="lg:col-span-5 p-5 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-6">
                {/* Category & Complete Product Name */}
                <div className="space-y-2.5">
                  <div className="text-xs font-extrabold uppercase tracking-widest text-[#065295] dark:text-sky-400">
                    {product.category}
                  </div>
                  <h2
                    id="customer-product-detail-title"
                    className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-tight break-words"
                  >
                    {product.productName}
                  </h2>
                </div>

                {/* SKU & Category Specification Grid */}
                <dl className="grid grid-cols-2 gap-4 py-4 border-y border-slate-200 dark:border-zinc-800">
                  <div className="space-y-1 min-w-0">
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      SKU / Part Code
                    </dt>
                    <dd className="text-sm sm:text-base font-mono font-bold text-[#065295] dark:text-sky-300 break-all">
                      {product.sku}
                    </dd>
                  </div>
                  <div className="space-y-1 min-w-0">
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      Category
                    </dt>
                    <dd className="text-sm sm:text-base font-semibold text-slate-800 dark:text-zinc-100 break-words">
                      {product.category}
                    </dd>
                  </div>
                </dl>

                {/* Retail Price (Prominent) & MRP (Displayed Separately) */}
                <div className="rounded-2xl bg-gradient-to-br from-emerald-50 via-white to-slate-50 dark:from-emerald-950/30 dark:via-zinc-950 dark:to-zinc-900 border border-emerald-200 dark:border-emerald-900/60 p-5 space-y-4">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                      Retail Price
                    </div>
                    <div className="mt-1 text-3xl sm:text-4xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 tracking-tight">
                      {formatInr(product.retailPrice)}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-emerald-200/70 dark:border-emerald-900/50 flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400 mr-2">
                        MRP
                      </span>
                      <span
                        className={`text-base sm:text-lg font-mono font-bold tabular-nums ${
                          hasMrpSavings
                            ? 'line-through text-slate-500 dark:text-zinc-400'
                            : 'text-slate-800 dark:text-zinc-200'
                        }`}
                      >
                        {formatInr(product.mrp)}
                      </span>
                    </div>

                    {hasMrpSavings && (
                      <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                        Save {formatInr(savingsAmount)} ({savingsPercent}% off)
                      </div>
                    )}
                  </div>
                </div>

                {/* Current Stock & Availability */}
                <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/70 p-4 sm:p-5 flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      Availability Status
                    </div>
                    <div className="flex items-center gap-2 text-sm sm:text-base font-bold">
                      {isOut ? (
                        <span className="text-red-600 dark:text-red-400 flex items-center gap-2">
                          <XCircle className="w-5 h-5 shrink-0" />
                          <span>Out of Stock</span>
                        </span>
                      ) : isLow ? (
                        <span className="text-amber-700 dark:text-amber-400 flex items-center gap-2">
                          <AlertTriangle className="w-5 h-5 shrink-0" />
                          <span>Low Stock</span>
                        </span>
                      ) : (
                        <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
                          <CheckCircle2 className="w-5 h-5 shrink-0" />
                          <span>In Stock</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      Current Stock
                    </div>
                    <div className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-[#065295] dark:text-sky-300">
                      {product.availableQty}{' '}
                      <span className="text-xs font-sans font-semibold text-slate-500 dark:text-zinc-400">
                        {product.availableQty === 1 ? 'unit' : 'units'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Quantity Selector & Return Action */}
              <div className="pt-5 border-t border-slate-200 dark:border-zinc-800 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-zinc-200">
                      Order Quantity
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      {isOut
                        ? 'Currently unavailable for ordering'
                        : qty > 0
                        ? `${qty} selected · ${formatInr(qty * product.retailPrice)}`
                        : 'Add quantity to include in order request'}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isOut || qty <= 0}
                      onClick={() => onUpdateQty(product, qty - 1)}
                      aria-label={`Decrease quantity for ${product.productName}`}
                      className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-300 dark:border-zinc-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={product.availableQty}
                      disabled={isOut}
                      value={qty}
                      onChange={(e) => onUpdateQty(product, Number(e.target.value))}
                      aria-label={`Quantity for ${product.productName}`}
                      className="w-16 min-h-[44px] text-center rounded-xl border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-base font-mono font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:opacity-40"
                    />
                    <button
                      type="button"
                      disabled={isOut || qty >= product.availableQty}
                      onClick={() => onUpdateQty(product, qty + 1)}
                      aria-label={`Increase quantity for ${product.productName}`}
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[48px] px-5 rounded-xl bg-[#065295] hover:bg-[#05447c] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back to Product List</span>
                  </button>

                  {!isOut && (
                    <button
                      type="button"
                      onClick={() => {
                        if (qty === 0) {
                          onUpdateQty(product, 1);
                        }
                        onClose();
                      }}
                      className="min-h-[48px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <span>{qty > 0 ? 'Keep in Order & Return' : 'Add 1 & Return'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
