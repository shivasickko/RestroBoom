import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, RefreshCw, ExternalLink } from 'lucide-react';

export function QRCard({
  restaurantName,
  tableLabel,
  tableCode,
  qrPath,
  tokenVersion,
  accentColor = '#c2410c',
  onRegenerate,
  canRegenerate = false,
}: {
  restaurantName: string;
  tableLabel: string;
  tableCode: string;
  qrPath: string;
  tokenVersion: number;
  accentColor?: string;
  onRegenerate?: () => void;
  canRegenerate?: boolean;
}) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const fullUrl = `${window.location.origin}${qrPath}`;

  useEffect(() => {
    QRCode.toDataURL(fullUrl, {
      width: 320,
      margin: 1,
      color: { dark: '#1c1917', light: '#ffffff' },
      errorCorrectionLevel: 'H',
    }).then(setDataUrl).catch(() => {});
  }, [fullUrl]);

  const handleDownload = () => {
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${restaurantName.toLowerCase().replace(/\s+/g, '-')}-${tableCode}-v${tokenVersion}.png`;
    a.click();
  };

  return (
    <div className="print-card bg-white rounded-2xl border border-stone-200 p-4 flex flex-col items-center text-center shadow-xs hover:shadow-md transition">
      <div className="w-full flex items-center justify-between text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-2">
        <span>{tableCode}</span>
        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium">Signed v{tokenVersion}</span>
      </div>
      <div className="text-xs font-medium text-stone-500">{restaurantName}</div>
      <div className="text-lg font-extrabold text-stone-900 mb-2">{tableLabel}</div>
      <div
        className="p-2.5 rounded-xl border-2 bg-white mb-2.5"
        style={{ borderColor: accentColor }}
      >
        {dataUrl ? (
          <img src={dataUrl} alt={`QR code for ${tableLabel}`} className="w-36 h-36 object-contain" />
        ) : (
          <div className="w-36 h-36 bg-stone-100 animate-pulse rounded-lg" />
        )}
      </div>
      <p className="text-[11px] text-stone-500 mb-3">Scan to view menu &amp; order instantly</p>
      <div className="no-print flex items-center gap-1.5 w-full">
        <a
          href={qrPath}
          target="_blank"
          rel="noreferrer"
          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 transition"
        >
          <ExternalLink className="w-3.5 h-3.5" /> Test
        </a>
        <button
          type="button"
          onClick={handleDownload}
          className="inline-flex items-center justify-center p-1.5 rounded-lg border border-stone-200 text-stone-700 hover:bg-stone-50 transition cursor-pointer"
          title="Download QR PNG"
        >
          <Download className="w-3.5 h-3.5" />
        </button>
        {canRegenerate && onRegenerate && (
          <button
            type="button"
            onClick={onRegenerate}
            className="inline-flex items-center justify-center p-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 transition cursor-pointer"
            title="Regenerate signed QR token (invalidates old sticker)"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
