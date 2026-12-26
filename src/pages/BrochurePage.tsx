import { ArrowLeft, Printer, ExternalLink } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

export function BrochurePage({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <div className="min-h-screen bg-stone-100 flex flex-col">
      <header className="no-print sticky top-0 z-20 bg-white border-b border-stone-200 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-stone-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Home
          </button>
          <span className="text-stone-300">|</span>
          <BrandLogo size="sm" />
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/brochure.html"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 bg-white text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open Standalone
          </a>
          <button
            type="button"
            onClick={() => {
              const win = window.open('/brochure.html', '_blank');
              win?.focus();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-orange-600 text-white text-xs font-semibold hover:bg-orange-700 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Print / Save PDF
          </button>
        </div>
      </header>
      <iframe
        src="/brochure.html"
        title="RestroBoom Sales Brochure"
        className="w-full flex-1 border-0 min-h-[calc(100vh-58px)]"
      />
    </div>
  );
}
