import { Package } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

export function extractGoogleDriveFileId(raw?: string): string {
  const u = String(raw || '').trim();
  if (!u) return '';
  if (/^https?:\/\/(?:drive|docs|drive\.usercontent)\.google\.com\//i.test(u)) {
    const fileMatch = u.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch?.[1]) return fileMatch[1];
    const dMatch = u.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (dMatch?.[1]) return dMatch[1];
    const idMatch = u.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (idMatch?.[1]) return idMatch[1];
  }
  const lh3Match = u.match(/^https?:\/\/lh\d+\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/i);
  if (lh3Match?.[1]) return lh3Match[1];
  return '';
}

export function getProductImageCandidates(raw?: string): string[] {
  const u = String(raw || '').trim();
  if (!u) return [];
  const fileId = extractGoogleDriveFileId(u);
  if (fileId) {
    const encodedId = encodeURIComponent(fileId);
    const isLh3Input = /^https?:\/\/lh\d+\.googleusercontent\.com\/d\//i.test(u);
    return Array.from(
      new Set([
        ...(isLh3Input ? [u] : []),
        `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`,
        `https://lh3.googleusercontent.com/d/${fileId}=w800`,
        `https://drive.google.com/uc?export=view&id=${fileId}`,
        `https://drive.google.com/thumbnail?id=${fileId}&sz=w400`,
        `/api/public/product-image/${encodedId}`,
      ])
    );
  }
  return [u];
}

export function useProductImageLoader(src?: string) {
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [loadedSrc, setLoadedSrc] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const candidates = useMemo(() => getProductImageCandidates(src), [src]);
  const activeSrc = candidates[candidateIdx] || '';
  const hasSource = candidates.length > 0;
  const isLoading = Boolean(activeSrc) && loadedSrc !== activeSrc;
  const isLoaded = Boolean(activeSrc) && loadedSrc === activeSrc;
  const isFailed = hasSource && !activeSrc;

  useEffect(() => {
    setCandidateIdx(0);
    setLoadedSrc('');
  }, [src, retryCount]);

  const handleLoad = useCallback(() => {
    setLoadedSrc(activeSrc);
  }, [activeSrc]);

  const handleError = useCallback(() => {
    setLoadedSrc('');
    setCandidateIdx((prev) => prev + 1);
  }, []);

  const retry = useCallback(() => {
    setLoadedSrc('');
    setCandidateIdx(0);
    setRetryCount((c) => c + 1);
  }, []);

  return {
    candidates,
    activeSrc,
    hasSource,
    isLoading,
    isLoaded,
    isFailed,
    handleLoad,
    handleError,
    retry,
  };
}

interface ProductThumbProps {
  src?: string;
  alt: string;
  sizeClass?: string;
  fit?: 'cover' | 'contain';
  loading?: 'lazy' | 'eager';
}

export function ProductThumb({
  src,
  alt,
  sizeClass = 'w-16 h-16',
  fit = 'cover',
  loading = 'lazy',
}: ProductThumbProps) {
  const { activeSrc, handleLoad, handleError } = useProductImageLoader(src);

  if (!activeSrc) {
    return (
      <div
        className={`${sizeClass} rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-slate-400 dark:text-zinc-500 shrink-0`}
        aria-label={alt}
      >
        <Package className="w-6 h-6" />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-xl border border-slate-200 dark:border-zinc-700 bg-white overflow-hidden shrink-0 flex items-center justify-center`}
    >
      <img
        key={activeSrc}
        src={activeSrc}
        alt={alt}
        loading={loading}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={handleLoad}
        onError={handleError}
        className={`w-full h-full ${fit === 'contain' ? 'object-contain' : 'object-cover'}`}
      />
    </div>
  );
}
