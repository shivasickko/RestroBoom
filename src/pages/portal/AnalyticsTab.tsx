import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Lock, TrendingUp } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import type { AuthState } from '../../types';
import type { PortalTabId } from './PortalLayout';

interface AnalyticsPayload {
  days: number;
  kpis: {
    revenueMinor: number;
    validOrders: number;
    voidedCount: number;
    aovMinor: number;
    taxMinor: number;
    discountMinor: number;
    totalScans: number;
    scanConversionPct: number;
    avgPrepMinutes: number;
  };
  channels: {
    qr: { orders: number; revenueMinor: number };
    pos: { orders: number; revenueMinor: number };
    takeaway: { orders: number; revenueMinor: number };
  };
  dailySeries: Array<{ day: string; orders: number; revenueMinor: number; qrMinor: number; posMinor: number }>;
  peakHours: Array<{ hour: number; label: string; orders: number; revenueMinor: number }>;
  topItems: Array<{ name: string; qtySold: number; revenueMinor: number }>;
  slowItems: Array<{ name: string; qtySold: number; priceMinor: number }>;
  paymentBreakdown: Array<{ method: string; count: number; totalMinor: number }>;
  busiestTables: Array<{ tableLabel: string; orders: number; revenueMinor: number }>;
  todayZReport: {
    date: string;
    totalOrders: number;
    voids: number;
    grossMinor: number;
    discountsMinor: number;
    taxMinor: number;
    netMinor: number;
    cashMinor: number;
    upiMinor: number;
    cardMinor: number;
    onlineMinor: number;
  };
}

const PIE_COLORS = ['#ea580c', '#2563eb', '#78716c'];

export function AnalyticsTab({ auth, onNavigateTab }: { auth: AuthState; onNavigateTab: (t: PortalTabId) => void }) {
  const rest = auth.restaurant!;
  const [days, setDays] = useState(30);
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!auth.capabilities?.analytics) return;
    setError('');
    api<AnalyticsPayload>(`/api/portal/analytics?days=${days}`)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Unable to load analytics.'));
  }, [days, auth.capabilities?.analytics]);

  if (!auth.capabilities?.analytics) {
    return (
      <div className="max-w-lg mx-auto my-12 bg-white rounded-3xl border border-stone-200 p-8 text-center">
        <Lock className="w-10 h-10 text-orange-600 mx-auto mb-3" />
        <h2 className="text-xl font-extrabold text-stone-900">Unified Analytics is Locked</h2>
        <p className="text-sm text-stone-600 mt-2 mb-6">
          Enable the <strong>Starter POS + Analytics Add-on</strong> or upgrade to <strong>Pro / Ultimate</strong> to unlock real-time QR + POS sales insights, peak hours &amp; shift Z-reports.
        </p>
        <button type="button" onClick={() => onNavigateTab('settings')} className="px-5 py-2.5 rounded-xl bg-stone-900 text-white text-sm font-bold cursor-pointer">
          View Plan Options
        </button>
      </div>
    );
  }

  if (error) {
    return <div className="p-5 rounded-2xl bg-red-50 border border-red-200 text-sm font-semibold text-red-700">{error}</div>;
  }

  if (!data) {
    return <div className="p-12 text-center text-sm text-stone-400">Calculating unified QR + POS analytics…</div>;
  }

  const trendData = data.dailySeries.map((d) => ({
    day: d.day.slice(5),
    QR: Math.round(d.qrMinor / 100),
    POS: Math.round(d.posMinor / 100),
  }));

  const channelPie = [
    { name: 'QR Table', value: Math.round(data.channels.qr.revenueMinor / 100) },
    { name: 'POS Counter', value: Math.round(data.channels.pos.revenueMinor / 100) },
    { name: 'Takeaway', value: Math.round(data.channels.takeaway.revenueMinor / 100) },
  ].filter((x) => x.value > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-950">Unified Restaurant Analytics</h1>
          <p className="text-xs text-stone-500">100% automatic from every QR order &amp; Lite Web POS bill — zero CSV uploads needed.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex bg-stone-200/70 p-1 rounded-xl">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${days === d ? 'bg-white shadow-xs text-stone-900' : 'text-stone-600'}`}
              >
                {d}d
              </button>
            ))}
          </div>
          {auth.capabilities?.exportCsv ? (
            <a
              href="/api/portal/analytics/export.csv"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </a>
          ) : (
            <span className="text-[11px] font-semibold text-stone-400 px-2">CSV Export (Ultimate)</span>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: `${days}-Day Net Revenue`, value: formatMoney(data.kpis.revenueMinor, rest.currency), sub: `${data.kpis.validOrders} orders (${data.kpis.voidedCount} voided)` },
          { label: 'Average Order Value', value: formatMoney(data.kpis.aovMinor, rest.currency), sub: `Tax collected: ${formatMoney(data.kpis.taxMinor, rest.currency)}` },
          { label: 'QR Scan → Order', value: `${data.kpis.scanConversionPct}%`, sub: `${data.kpis.totalScans} scans · ${data.channels.qr.orders} QR orders` },
          { label: 'Avg Kitchen Prep', value: `${data.kpis.avgPrepMinutes} min`, sub: `Discounts: ${formatMoney(data.kpis.discountMinor, rest.currency)}` },
        ].map((k) => (
          <div key={k.label} className="bg-white rounded-2xl border border-stone-200 p-5">
            <div className="text-xs font-semibold text-stone-500 flex items-center justify-between">
              {k.label} <TrendingUp className="w-3.5 h-3.5 text-orange-600" />
            </div>
            <div className="text-2xl font-black text-stone-950 mt-2">{k.value}</div>
            <div className="text-xs text-stone-400 mt-1">{k.sub}</div>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-stone-200 p-5">
          <h2 className="font-bold text-sm text-stone-900 mb-4">Revenue Trend: QR Ordering vs. POS Counter</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0efed" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area type="monotone" dataKey="QR" stackId="1" stroke="#ea580c" fill="#fed7aa" />
                <Area type="monotone" dataKey="POS" stackId="1" stroke="#2563eb" fill="#bfdbfe" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5">
          <h2 className="font-bold text-sm text-stone-900 mb-4">Channel Split</h2>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={channelPie} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={3}>
                  {channelPie.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1.5 text-xs mt-2">
            {channelPie.map((c, i) => (
              <div key={c.name} className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 font-medium text-stone-700">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                  {c.name}
                </span>
                <span className="font-bold">{rest.currency === 'INR' ? `₹${c.value.toLocaleString('en-IN')}` : `$${c.value.toLocaleString()}`}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Peak Hours & Z-Report */}
      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-stone-200 p-5">
          <h2 className="font-bold text-sm text-stone-900 mb-4">Peak Hours Heatmap (Orders by Hour)</h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.peakHours}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0efed" />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={2} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="orders" fill="#ea580c" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-stone-950 text-white rounded-2xl p-5 space-y-3">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-widest text-orange-400">Shift Close / Z-Report</div>
            <h2 className="font-extrabold text-lg">Today ({data.todayZReport.date})</h2>
          </div>
          <div className="space-y-1.5 text-xs border-t border-stone-800 pt-3">
            <div className="flex justify-between text-stone-300"><span>Total Orders</span><strong>{data.todayZReport.totalOrders}</strong></div>
            <div className="flex justify-between text-stone-300"><span>Voided Bills</span><strong className="text-red-400">{data.todayZReport.voids}</strong></div>
            <div className="flex justify-between text-stone-300"><span>Gross Sales</span><span>{formatMoney(data.todayZReport.grossMinor, rest.currency)}</span></div>
            <div className="flex justify-between text-stone-300"><span>Discounts</span><span>-{formatMoney(data.todayZReport.discountsMinor, rest.currency)}</span></div>
            <div className="flex justify-between text-stone-300"><span>GST / Tax</span><span>{formatMoney(data.todayZReport.taxMinor, rest.currency)}</span></div>
            <div className="flex justify-between text-base font-black pt-2 border-t border-stone-800">
              <span>Net Collected</span><span className="text-orange-400">{formatMoney(data.todayZReport.netMinor, rest.currency)}</span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-2 text-center">
            {[
              { l: 'UPI', v: data.todayZReport.upiMinor },
              { l: 'Cash', v: data.todayZReport.cashMinor },
              { l: 'Card', v: data.todayZReport.cardMinor },
            ].map((p) => (
              <div key={p.l} className="bg-stone-900 rounded-xl p-2">
                <div className="text-[10px] text-stone-400">{p.l}</div>
                <div className="text-xs font-bold mt-0.5">{formatMoney(p.v, rest.currency)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Top vs Slow Movers & Busiest Tables */}
      <div className="grid md:grid-cols-3 gap-5">
        <div className="bg-white rounded-2xl border border-stone-200 p-5">
          <h3 className="font-bold text-sm text-stone-900 mb-3">Top-Selling Dishes</h3>
          <div className="space-y-2.5">
            {data.topItems.slice(0, 6).map((it, idx) => (
              <div key={it.name} className="flex items-center justify-between text-xs gap-2">
                <span className="truncate font-medium text-stone-800">
                  <span className="text-orange-600 font-bold mr-1.5">#{idx + 1}</span>
                  {it.name}
                </span>
                <span className="font-bold text-stone-900 shrink-0">{it.qtySold} · {formatMoney(it.revenueMinor, rest.currency)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5">
          <h3 className="font-bold text-sm text-stone-900 mb-3">Slow-Moving Dishes</h3>
          <div className="space-y-2.5">
            {data.slowItems.map((it) => (
              <div key={it.name} className="flex items-center justify-between text-xs gap-2">
                <span className="truncate font-medium text-stone-700">{it.name}</span>
                <span className="text-amber-700 font-bold shrink-0">{it.qtySold} sold</span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-stone-400 mt-3">Tip: Consider promoting or replacing dishes with consistently low volume.</p>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5">
          <h3 className="font-bold text-sm text-stone-900 mb-3">Busiest Tables</h3>
          <div className="space-y-2.5">
            {data.busiestTables.map((t) => (
              <div key={t.tableLabel} className="flex items-center justify-between text-xs gap-2">
                <span className="font-medium text-stone-800">{t.tableLabel}</span>
                <span className="font-bold text-stone-900">{t.orders} orders · {formatMoney(t.revenueMinor, rest.currency)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
