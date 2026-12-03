import { Package } from 'lucide-react';
import { useEffect, useState } from 'react';

interface ProductThumbProps {
  src?: string;
  alt: string;
  sizeClass?: string;
}

export function ProductThumb({ src, alt, sizeClass = 'w-16 h-16' }: ProductThumbProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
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
      className={`${sizeClass} rounded-xl border border-slate-200 dark:border-zinc-700 bg-white overflow-hidden shrink-0`}
    >
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}
