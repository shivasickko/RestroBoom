import { useState, type FormEvent } from 'react';
import { Plus, Printer, ShieldCheck } from 'lucide-react';
import { QRCard } from '../../components/QRCard';
import { api, ApiError } from '../../lib/api';
import type { AuthState } from '../../types';
import type { TableItem } from './PortalLayout';

export function TablesTab({
  auth,
  tables,
  onRefresh,
}: {
  auth: AuthState;
  tables: TableItem[];
  onRefresh: () => void;
}) {
  const rest = auth.restaurant!;
  const canManage = ['owner', 'manager'].includes(auth.activeStaff.role) || Boolean(auth.impersonatedBy);

  const [label, setLabel] = useState('');
  const [code, setCode] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [error, setError] = useState('');

  const addTable = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api('/api/portal/tables', {
        method: 'POST',
        body: JSON.stringify({ label, code: code.toUpperCase(), capacity: Number(capacity) || 4 }),
      });
      setLabel('');
      setCode('');
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to add table.');
    }
  };

  const regenerate = async (tbl: TableItem) => {
    if (!window.confirm(`Rotate QR signature for ${tbl.label}? Any old printed QR sticker will stop accepting orders immediately.`)) return;
    await api(`/api/portal/tables/${tbl.id}/regenerate-qr`, { method: 'POST' });
    onRefresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-950">Tables &amp; Signed QR Codes</h1>
          <p className="text-xs text-stone-500">
            {tables.length} / {rest.maxTables} tables used · Every QR contains an HMAC-SHA256 signature to prevent spoofed remote orders.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="no-print inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold hover:bg-stone-800 cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" /> Print All QR Cards
        </button>
      </div>

      <div className="no-print bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 text-xs text-emerald-900 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
        <span>
          <strong>Anti-Spoof Security:</strong> Changing <code>?t=T5</code> manually in the browser won’t work without the matching HMAC signature. If someone posts a photo of a table QR online, hit the refresh icon on that table to revoke it instantly.
        </span>
      </div>

      {canManage && (
        <form onSubmit={addTable} className="no-print flex flex-wrap gap-2 bg-white border border-stone-200 rounded-2xl p-4">
          <input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (e.g., Patio 1)" className="flex-1 min-w-[140px] px-3 py-2 rounded-xl border border-stone-200 text-sm" />
          <input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code (e.g., P1)" className="w-28 px-3 py-2 rounded-xl border border-stone-200 text-sm uppercase" />
          <input type="number" min="1" max="30" value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="Seats" className="w-24 px-3 py-2 rounded-xl border border-stone-200 text-sm" />
          <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold hover:bg-orange-700 cursor-pointer">
            <Plus className="w-4 h-4" /> Add Table
          </button>
        </form>
      )}
      {error && <div className="p-3 rounded-xl bg-red-50 text-xs font-semibold text-red-700">{error}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
        {tables.map((t) => (
          <QRCard
            key={t.id}
            restaurantName={rest.name}
            tableLabel={t.label}
            tableCode={t.code}
            qrPath={t.qrPath}
            tokenVersion={t.tokenVersion}
            accentColor={rest.accentColor}
            canRegenerate={canManage}
            onRegenerate={() => regenerate(t)}
          />
        ))}
      </div>
    </div>
  );
}
