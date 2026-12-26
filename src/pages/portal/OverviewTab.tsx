import { AlertCircle, ArrowUpRight, Bell, CheckCircle2, ChefHat, MonitorSmartphone, QrCode, TrendingUp } from 'lucide-react';
import { formatMoney, formatShortTime } from '../../lib/format';
import type { AuthState, MenuItem, OrderRecord } from '../../types';
import type { PortalTabId, ServiceRequestItem, TableItem } from './PortalLayout';

export function OverviewTab({
  auth,
  orders,
  tables,
  items,
  serviceRequests,
  onNavigateTab,
  onResolveRequest,
}: {
  auth: AuthState;
  orders: OrderRecord[];
  tables: TableItem[];
  items: MenuItem[];
  serviceRequests: ServiceRequestItem[];
  onNavigateTab: (t: PortalTabId) => void;
  onResolveRequest: (id: string) => void;
}) {
  const rest = auth.restaurant!;
  const today = new Date().toISOString().slice(0, 10);
  const validToday = orders.filter((o) => o.status !== 'voided' && o.createdAt.startsWith(today));
  const todayRevenue = validToday.reduce((s, o) => s + o.totalMinor, 0);
  const qrToday = validToday.filter((o) => o.channel === 'qr').length;
  const liveTickets = orders.filter((o) => o.status === 'received' || o.status === 'preparing').length;
  const soldOutCount = items.filter((i) => !i.available).length;
  const firstTableQr = tables[0]?.qrPath || `/r/${rest.slug}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-stone-950">Welcome back, {auth.activeStaff.name}</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            {rest.name} &bull; {rest.plan.toUpperCase()} Plan{rest.posAnalyticsAddon ? ' + POS & Analytics Add-on' : ''} &bull; Active Role: <strong className="uppercase">{auth.activeStaff.role}</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={firstTableQr}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-stone-200 text-xs font-bold text-stone-800 hover:bg-stone-50"
          >
            <QrCode className="w-3.5 h-3.5 text-orange-600" /> Preview Diner QR <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
          {auth.capabilities?.pos && (
            <button
              type="button"
              onClick={() => onNavigateTab('pos')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold hover:bg-orange-700 cursor-pointer"
            >
              <MonitorSmartphone className="w-3.5 h-3.5" /> Open Lite POS
            </button>
          )}
        </div>
      </div>

      {/* Live Alerts */}
      {serviceRequests.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-2">
          <div className="text-xs font-extrabold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
            <Bell className="w-4 h-4" /> Open Table Requests ({serviceRequests.length})
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {serviceRequests.map((r) => (
              <div key={r.id} className="bg-white rounded-xl p-3 border border-amber-200 flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-stone-900">{r.tableLabel}</div>
                  <div className="text-xs text-amber-800 capitalize">
                    Requested {r.type === 'bill' ? 'Bill' : r.type === 'water' ? 'Water' : 'Waiter'} · {formatShortTime(r.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onResolveRequest(r.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Done
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Today's Revenue", value: formatMoney(todayRevenue, rest.currency), sub: `${validToday.length} paid/active orders`, icon: TrendingUp },
          { label: 'Active Kitchen Tickets', value: String(liveTickets), sub: 'Received + Preparing', icon: ChefHat },
          { label: 'QR Orders Today', value: String(qrToday), sub: `${tables.reduce((s, t) => s + t.scanCount, 0)} total QR scans`, icon: QrCode },
          { label: 'Menu Items Sold Out', value: String(soldOutCount), sub: `of ${items.length} dishes`, icon: AlertCircle },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-white rounded-2xl border border-stone-200 p-5">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-stone-500">{k.label}</span>
                <Icon className="w-4 h-4 text-orange-600" />
              </div>
              <div className="text-2xl font-black text-stone-950">{k.value}</div>
              <div className="text-xs text-stone-400 mt-1">{k.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Recent Orders */}
      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
          <h2 className="font-bold text-stone-900">Recent Orders (QR + POS Unified)</h2>
          <button
            type="button"
            onClick={() => onNavigateTab(auth.capabilities?.kds ? 'kds' : 'pos')}
            className="text-xs font-bold text-orange-700 hover:underline cursor-pointer"
          >
            View All →
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-stone-500 text-xs uppercase tracking-wider">
              <tr>
                <th className="text-left px-5 py-3">Invoice</th>
                <th className="text-left px-4 py-3">Table</th>
                <th className="text-left px-4 py-3">Channel</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-left px-4 py-3">Payment</th>
                <th className="text-right px-5 py-3">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {orders.slice(0, 8).map((o) => (
                <tr key={o.id} className="hover:bg-stone-50/70">
                  <td className="px-5 py-3 font-mono text-xs font-bold text-stone-900">{o.invoiceNumber}</td>
                  <td className="px-4 py-3 text-stone-700 font-medium">{o.tableLabel}</td>
                  <td className="px-4 py-3">
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                      o.channel === 'qr' ? 'bg-orange-100 text-orange-800' : o.channel === 'pos' ? 'bg-blue-100 text-blue-800' : 'bg-stone-100 text-stone-700'
                    }`}>
                      {o.channel}
                    </span>
                  </td>
                  <td className="px-4 py-3 capitalize text-xs font-semibold text-stone-600">{o.status}</td>
                  <td className="px-4 py-3 capitalize text-xs text-stone-500">{o.paymentStatus} ({o.paymentMethod})</td>
                  <td className="px-5 py-3 text-right font-bold text-stone-900">{formatMoney(o.totalMinor, rest.currency)}</td>
                </tr>
              ))}
              {orders.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-stone-400">No orders yet. Place one from POS or scan a table QR!</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
