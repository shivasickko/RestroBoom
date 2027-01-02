import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

/**
 * Responsive Modal / Bottom Sheet:
 * - On phones (<640px): slides smoothly up as a thumb-reachable bottom sheet with drag handle & safe-area padding.
 * - On tablets/desktop: renders as a centered dialog.
 */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-stone-950/60"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`animate-sheet-up w-full ${maxWidth} bg-white rounded-t-[28px] sm:rounded-2xl shadow-2xl border-t sm:border border-stone-200 overflow-hidden max-h-[90dvh] flex flex-col`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-stone-300" />
        </div>

        <div className="flex items-start justify-between px-5 pt-2.5 sm:pt-4 pb-3.5 border-b border-stone-100 shrink-0">
          <div className="pr-3 min-w-0">
            <h3 className="text-base sm:text-lg font-extrabold text-stone-900 leading-snug">{title}</h3>
            {subtitle && <p className="text-xs text-stone-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="tap-scale p-2 -mr-1 rounded-full text-stone-500 hover:text-stone-900 bg-stone-100 hover:bg-stone-200 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto overscroll-contain safe-bottom">{children}</div>
      </div>
    </div>
  );
}
