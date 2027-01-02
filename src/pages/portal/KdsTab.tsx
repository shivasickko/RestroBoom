import { useState } from 'react';
import { Bell, CheckCircle2, Lock, RefreshCw, Ban } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatMoney, formatShortTime } from '../../lib/format';
import type { AuthState, OrderRecord } from '../../types';
import type { PortalTabId, ServiceRequestItem } from './PortalLayout';

export function KdsTab({
  auth,
  orders,
  serviceRequests,
  onRefresh,
  onNavigateTab,
}: {
  auth: AuthState;
  orders: OrderRecord[];
  serviceRequests: ServiceRequestItem[];
  onRefresh: () => void;
  onNavigateTab: (t: PortalTabId) => void;
}) {
  const rest = auth.restaurant!;
  const [error, setError] = useState('');
  const [mobileCol, setMobileCol] = useState<'received' | 'preparing' | 'ready'>('received');

  if (!auth.capabilities?.kds) {
    return (
      <div className="max-w-lg mx-auto my-12 bg-white rounded-3xl border border-stone-200 p-8 text-center">
        <Lock className="w-10 h-10 text-orange-600 mx-auto mb-3" />
        <h2 className="text-xl font-extrabold text-stone-900">Kitchen Display (KDS) Requires Pro</h2>
        <p className="text-sm text-stone-600 mt-2 mb-6">Upgrade to Pro or Ultimate to unlock live real-time QR &amp; POS kitchen ticket routing.</p>
        <button type="button" onClick={() => onNavigateTab('settings')} className="px-5 py-2.5 rounded-xl bg-stone-900 text-white text-sm font-bold cursor-pointer">
          View Plan
        </button>
      </div>
    );
  }

  const updateStatus = async (id: string, status: string, reason?: string) => {
    setError('');
    try {
      await api(`/api/portal/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status, reason }) });
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed.');
    }
  };

  const columns: Array<{ key: OrderRecord['status']; title: string; color: string; next?: OrderRecord['status']; nextLabel?: string }> = [
    { key: 'received', title: 'New Orders', color: 'border-t-orange-500', next: 'preparing', nextLabel: 'Start Preparing' },
    { key: 'preparing', title: 'Cooking / Preparing', color: 'border-t-amber-500', next: 'ready', nextLabel: 'Mark Ready' },
    { key: 'ready', title: 'Ready to Serve', color: 'border-t-emerald-500', next: 'served', nextLabel: 'Mark Served' },
  ];

  const canVoid = ['owner', 'manager'].includes(auth.activeStaff.role) || Boolean(auth.impersonatedBy);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-950">Kitchen Display System (KDS)</h1>
          <p className="text-xs text-stone-500">Real-time SSE ticket board — updates automatically with zero refreshes.</p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-stone-200 text-xs font-bold hover:bg-stone-50 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">{error}</div>}

      {serviceRequests.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {serviceRequests.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={async () => {
                await api(`/api/portal/service-requests/${r.id}/resolve`, { method: 'PATCH' });
                onRefresh();
              }}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-100 border border-amber-300 text-xs font-bold text-amber-900 cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5" /> {r.tableLabel} · {r.type.toUpperCase()} <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
            </button>
          ))}
        </div>
      )}

      {/* Mobile Segmented Status Tabs (no endless stacked scrolling!) */}
      <div className="md:hidden grid grid-cols-3 gap-1.5 bg-stone-200/80 p-1 rounded-2xl">
        {columns.map((col) => {
          const count = orders.filter((o) => o.status === col.key).length;
          const active = mobileCol === col.key;
          return (
            <button
              key={col.key}
              type="button"
              onClick={() => setMobileCol(col.key as 'received' | 'preparing' | 'ready')}
              className={`tap-scale min-h-[42px] rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                active ? 'bg-white text-stone-950 shadow-xs' : 'text-stone-600'
              }`}
            >
              <span>{col.key === 'received' ? 'New' : col.key === 'preparing' ? 'Cooking' : 'Ready'}</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${active ? 'bg-orange-100 text-orange-800' : 'bg-stone-300/60 text-stone-700'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid md:grid-cols-3 gap-4 items-start">
        {columns.map((col) => {
          const list = orders.filter((o) => o.status === col.key);
          const hideOnMobile = mobileCol !== col.key ? 'hidden md:block' : 'block';
          return (
            <div key={col.key} className={`space-y-3 ${hideOnMobile}`}>
              <div className={`bg-white rounded-2xl border border-stone-200 border-t-4 ${col.color} px-4 py-3 flex items-center justify-between`}>
                <span className="font-extrabold text-sm text-stone-900">{col.title}</span>
                <span className="px-2 py-0.5 rounded-full bg-stone-100 text-xs font-bold text-stone-700">{list.length}</span>
              </div>
              {list.map((o) => (
                <div key={o.id} className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs space-y-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-base font-black text-stone-900">{o.tableLabel}</span>
                        <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-md ${
                          o.channel === 'qr' ? 'bg-orange-100 text-orange-800' : 'bg-blue-100 text-blue-800'
                        }`}>
                          {o.channel}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-stone-400">{o.invoiceNumber} · {formatShortTime(o.createdAt)}</div>
                    </div>
                    <span className="text-xs font-bold text-stone-700">{formatMoney(o.totalMinor, rest.currency)}</span>
                  </div>

                  <ul className="space-y-1.5 border-t border-b border-stone-100 py-2.5 text-sm">
                    {o.items.map((it, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="font-black text-orange-700 w-5">{it.quantity}×</span>
                        <div>
                          <div className="font-semibold text-stone-900 leading-tight">{it.name}</div>
                          {it.modifiers?.length > 0 && (
                            <div className="text-[11px] text-stone-500">{it.modifiers.map((m) => m.name).join(', ')}</div>
                          )}
                          {it.notes && <div className="text-[11px] italic text-amber-700">“{it.notes}”</div>}
                        </div>
                      </li>
                    ))}
                  </ul>
                  {o.notes && <div className="text-xs bg-amber-50 text-amber-900 rounded-lg p-2">Note: {o.notes}</div>}

                  <div className="flex items-center gap-2">
                    {col.next && (
                      <button
                        type="button"
                        onClick={() => updateStatus(o.id, col.next!)}
                        className="flex-1 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold hover:bg-stone-800 cursor-pointer"
                      >
                        {col.nextLabel}
                      </button>
                    )}
                    {canVoid && (
                      <button
                        type="button"
                        onClick={() => {
                          const reason = window.prompt('Reason for voiding this order (saved in immutable audit log):', 'Customer cancelled');
                          if (reason !== null) updateStatus(o.id, 'voided', reason);
                        }}
                        className="p-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                        title="Void order (Owner/Manager only)"
                      >
                        <Ban className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {list.length === 0 && (
                <div className="bg-stone-50 border border-dashed border-stone-200 rounded-2xl p-8 text-center text-xs text-stone-400">
                  All clear here!
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
