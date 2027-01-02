import { useEffect, useState } from 'react';
import {
  Activity,
  Eye,
  LogOut,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Store,
  TrendingUp,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { api } from '../lib/api';
import { formatMoney, formatShortDate } from '../lib/format';
import type { AuthState, PlanId } from '../types';

interface AdminTenant {
  id: string;
  slug: string;
  name: string;
  cuisine: string;
  plan: PlanId;
  posAnalyticsAddon: boolean;
  billingCycle: 'monthly' | 'annual';
  status: string;
  currency: string;
  maxTables: number;
  mrrInr: number;
  orders: number;
  gmvMinor: number;
  tables: number;
  scans: number;
}

interface AdminOverview {
  metrics: {
    totalTenants: number;
    activeTenants: number;
    suspendedTenants: number;
    totalMrrInr: number;
    projectedArrInr: number;
    totalOrders: number;
    totalGmvMinor: number;
    activeLiveStreams: number;
  };
  tenants: AdminTenant[];
  logs: Array<{
    id: string;
    actorName: string;
    actorRole: string;
    action: string;
    entityType: string;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
}

export function AdminPage({
  auth,
  onAuthChange,
  onLogout,
  onNavigate,
}: {
  auth: AuthState;
  onAuthChange: (next: AuthState) => void;
  onLogout: () => void;
  onNavigate: (path: string) => void;
}) {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');

  const load = () => {
    api<AdminOverview>('/api/admin/overview')
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load overview.'));
  };

  useEffect(load, []);

  const updateTenant = async (id: string, patch: Record<string, unknown>) => {
    await api(`/api/admin/tenants/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
    load();
  };

  const impersonate = async (id: string) => {
    await api(`/api/admin/tenants/${id}/impersonate`, { method: 'POST' });
    const me = await api<AuthState>('/api/auth/me');
    onAuthChange(me);
    onNavigate('/portal');
  };

  return (
    <div className="min-h-screen bg-stone-100">
      <header className="bg-stone-950 text-white border-b border-stone-800 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-5 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandLogo dark size="sm" />
            <span className="text-[11px] font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-orange-600/20 text-orange-300 border border-orange-500/30">
              Super-Admin Control
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-xs text-stone-400">{auth.user.email}</span>
            <button type="button" onClick={load} className="p-2 rounded-lg hover:bg-stone-800 text-stone-300 cursor-pointer" title="Refresh">
              <RefreshCw className="w-4 h-4" />
            </button>
            <button type="button" onClick={onLogout} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-semibold cursor-pointer">
              <LogOut className="w-3.5 h-3.5" /> Logout
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-5 py-7 space-y-6">
        {error && <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-sm font-semibold text-red-700">{error}</div>}

        {!data ? (
          <div className="p-16 text-center text-stone-500 text-sm">Loading platform console…</div>
        ) : (
          <>
            {/* Platform Metrics */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Monthly Recurring Revenue', value: `₹${data.metrics.totalMrrInr.toLocaleString('en-IN')}`, sub: `ARR: ₹${data.metrics.projectedArrInr.toLocaleString('en-IN')}`, icon: TrendingUp },
                { label: 'Active Restaurants', value: `${data.metrics.activeTenants} / ${data.metrics.totalTenants}`, sub: `${data.metrics.suspendedTenants} suspended`, icon: Store },
                { label: 'Platform GMV (All Orders)', value: formatMoney(data.metrics.totalGmvMinor, 'INR'), sub: `${data.metrics.totalOrders.toLocaleString()} total orders`, icon: ShieldCheck },
                { label: 'Live KDS/POS Streams', value: String(data.metrics.activeLiveStreams), sub: 'Real-time SSE connections', icon: Activity },
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <div key={m.label} className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-stone-500">{m.label}</span>
                      <Icon className="w-4 h-4 text-orange-600" />
                    </div>
                    <div className="text-2xl font-black text-stone-950">{m.value}</div>
                    <div className="text-xs text-stone-400 mt-1">{m.sub}</div>
                  </div>
                );
              })}
            </div>

            {/* Tenant Control Table */}
            <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
              <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
                <div>
                  <h2 className="font-extrabold text-stone-900">All Restaurants (Tenants)</h2>
                  <p className="text-xs text-stone-500">Change plans, toggle Starter POS + Analytics add-on, pause non-paying accounts, or impersonate for support.</p>
                </div>
              </div>
              <div className="overflow-x-auto no-scrollbar">
                <table className="w-full min-w-[780px] text-sm">
                  <thead className="bg-stone-50 text-stone-500 text-xs uppercase tracking-wider">
                    <tr>
                      <th className="text-left px-5 py-3">Restaurant</th>
                      <th className="text-left px-4 py-3">Plan</th>
                      <th className="text-left px-4 py-3">Add-on</th>
                      <th className="text-left px-4 py-3">Billing</th>
                      <th className="text-left px-4 py-3">Status</th>
                      <th className="text-right px-4 py-3">MRR</th>
                      <th className="text-right px-4 py-3">Orders / GMV</th>
                      <th className="text-right px-5 py-3">Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {data.tenants.map((t) => (
                      <tr key={t.id} className="hover:bg-stone-50/70">
                        <td className="px-5 py-3.5">
                          <div className="font-bold text-stone-900">{t.name}</div>
                          <div className="text-xs text-stone-400 font-mono">/r/{t.slug} · {t.tables} tables · {t.scans} scans</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <select
                            value={t.plan}
                            onChange={(e) => updateTenant(t.id, { plan: e.target.value })}
                            className="px-2.5 py-1 rounded-lg border border-stone-200 text-xs font-bold uppercase bg-white"
                          >
                            <option value="starter">Starter</option>
                            <option value="pro">Pro</option>
                            <option value="ultimate">Ultimate</option>
                          </select>
                        </td>
                        <td className="px-4 py-3.5">
                          {t.plan === 'starter' ? (
                            <button
                              type="button"
                              onClick={() => updateTenant(t.id, { posAnalyticsAddon: !t.posAnalyticsAddon })}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                                t.posAnalyticsAddon ? 'bg-orange-100 text-orange-800' : 'bg-stone-100 text-stone-500'
                              }`}
                            >
                              {t.posAnalyticsAddon ? 'POS+Analytics ON' : 'OFF'}
                            </button>
                          ) : (
                            <span className="text-xs text-stone-400">Included</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <select
                            value={t.billingCycle}
                            onChange={(e) => updateTenant(t.id, { billingCycle: e.target.value })}
                            className="px-2 py-1 rounded-lg border border-stone-200 text-xs bg-white capitalize"
                          >
                            <option value="monthly">Monthly</option>
                            <option value="annual">Annual</option>
                          </select>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className={`text-[11px] font-bold uppercase px-2.5 py-1 rounded-full ${
                            t.status === 'active' ? 'bg-emerald-100 text-emerald-800' :
                            t.status === 'trial' ? 'bg-blue-100 text-blue-800' :
                            'bg-red-100 text-red-800'
                          }`}>
                            {t.status}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold text-stone-900">
                          ₹{t.mrrInr.toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-3.5 text-right text-xs">
                          <div className="font-bold text-stone-800">{t.orders} orders</div>
                          <div className="text-stone-400">{formatMoney(t.gmvMinor, t.currency)}</div>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => impersonate(t.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-bold hover:bg-stone-800 cursor-pointer"
                              title="Support view-as-tenant (audited)"
                            >
                              <Eye className="w-3.5 h-3.5" /> Enter
                            </button>
                            <button
                              type="button"
                              onClick={() => updateTenant(t.id, { status: t.status === 'suspended' ? 'active' : 'suspended' })}
                              className={`p-1.5 rounded-lg border cursor-pointer ${
                                t.status === 'suspended'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : 'border-red-200 bg-red-50 text-red-700'
                              }`}
                              title={t.status === 'suspended' ? 'Reactivate account' : 'Suspend non-paying account'}
                            >
                              {t.status === 'suspended' ? <PlayCircle className="w-4 h-4" /> : <PauseCircle className="w-4 h-4" />}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Platform Audit Log */}
            <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-stone-100 font-bold text-sm">Platform-Wide Security Audit Log</div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-stone-50 text-stone-500 uppercase">
                    <tr>
                      <th className="text-left px-4 py-2.5">Timestamp</th>
                      <th className="text-left px-4 py-2.5">Actor</th>
                      <th className="text-left px-4 py-2.5">Action</th>
                      <th className="text-left px-4 py-2.5">Metadata</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {data.logs.slice(0, 25).map((l) => (
                      <tr key={l.id}>
                        <td className="px-4 py-2.5 whitespace-nowrap text-stone-500">{formatShortDate(l.createdAt)}</td>
                        <td className="px-4 py-2.5 font-semibold">{l.actorName} <span className="text-stone-400">({l.actorRole})</span></td>
                        <td className="px-4 py-2.5 font-mono font-bold text-orange-800">{l.action}</td>
                        <td className="px-4 py-2.5 font-mono text-stone-500 max-w-md truncate">{JSON.stringify(l.metadata)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
