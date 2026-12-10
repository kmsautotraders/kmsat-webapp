import { Package } from 'lucide-react';
import { useEffect, useState } from 'react';

export function getProductImageCandidates(raw?: string): string[] {
  const u = String(raw || '').trim();
  if (!u) return [];
  if (/^https?:\/\/drive\.google\.com\//i.test(u)) {
    const fileMatch = u.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const idMatch = u.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    const fileId = fileMatch?.[1] || idMatch?.[1] || '';
    if (fileId) {
      return Array.from(
        new Set([
          `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`,
          `https://lh3.googleusercontent.com/d/${fileId}=w800`,
          `https://drive.google.com/uc?export=view&id=${fileId}`,
        ])
      );
    }
  }
  const lh3Match = u.match(/^https?:\/\/lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/i);
  if (lh3Match && lh3Match[1]) {
    const fileId = lh3Match[1];
    return Array.from(
      new Set([
        u,
        `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`,
        `https://drive.google.com/uc?export=view&id=${fileId}`,
      ])
    );
  }
  return [u];
}

interface ProductThumbProps {
  src?: string;
  alt: string;
  sizeClass?: string;
  fit?: 'cover' | 'contain';
}

export function ProductThumb({
  src,
  alt,
  sizeClass = 'w-16 h-16',
  fit = 'cover',
}: ProductThumbProps) {
  const [candidateIdx, setCandidateIdx] = useState(0);
  const candidates = getProductImageCandidates(src);
  const activeSrc = candidates[candidateIdx] || '';

  useEffect(() => {
    setCandidateIdx(0);
  }, [src]);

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
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setCandidateIdx((prev) => prev + 1)}
        className={`w-full h-full ${fit === 'contain' ? 'object-contain' : 'object-cover'}`}
      />
    </div>
  );
}

