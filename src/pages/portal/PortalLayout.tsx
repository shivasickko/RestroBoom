import { lazy, Suspense, useEffect, useState } from 'react';
import {
  BarChart3,
  ChefHat,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  MonitorSmartphone,
  QrCode,
  Settings,
  ShieldAlert,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';
import { Modal } from '../../components/Modal';
import { api, ApiError } from '../../lib/api';
import type { AuthState, MenuCategory, MenuItem, OrderRecord } from '../../types';
import { OverviewTab } from './OverviewTab';

// Tab-level code splitting so Analytics/Recharts only loads when opened!
const PosTab = lazy(() => import('./PosTab').then((m) => ({ default: m.PosTab })));
const KdsTab = lazy(() => import('./KdsTab').then((m) => ({ default: m.KdsTab })));
const MenuTab = lazy(() => import('./MenuTab').then((m) => ({ default: m.MenuTab })));
const TablesTab = lazy(() => import('./TablesTab').then((m) => ({ default: m.TablesTab })));
const AnalyticsTab = lazy(() => import('./AnalyticsTab').then((m) => ({ default: m.AnalyticsTab })));
const StaffTab = lazy(() => import('./StaffTab').then((m) => ({ default: m.StaffTab })));
const SettingsTab = lazy(() => import('./SettingsTab').then((m) => ({ default: m.SettingsTab })));

export type PortalTabId = 'overview' | 'pos' | 'kds' | 'menu' | 'tables' | 'analytics' | 'staff' | 'settings';

export interface TableItem {
  id: string;
  label: string;
  code: string;
  capacity: number;
  tokenVersion: number;
  active: boolean;
  scanCount: number;
  qrPath: string;
}

export interface ServiceRequestItem {
  id: string;
  tableLabel: string;
  type: 'waiter' | 'bill' | 'water';
  createdAt: string;
}

export function PortalLayout({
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
  const rest = auth.restaurant!;
  const caps = auth.capabilities!;
  const [tab, setTab] = useState<PortalTabId>(
    auth.activeStaff.role === 'kitchen' ? 'kds' : auth.activeStaff.role === 'cashier' && caps.pos ? 'pos' : 'overview'
  );
  const [mobileNav, setMobileNav] = useState(false);

  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<TableItem[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [serviceRequests, setServiceRequests] = useState<ServiceRequestItem[]>([]);
  const [liveConnected, setLiveConnected] = useState(false);

  const [pinModal, setPinModal] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  const refreshMenu = () =>
    api<{ categories: MenuCategory[]; items: MenuItem[] }>('/api/portal/menu')
      .then((res) => {
        setCategories(res.categories);
        setItems(res.items);
      })
      .catch(() => {});

  const refreshTables = () =>
    api<{ tables: TableItem[] }>('/api/portal/tables')
      .then((res) => setTables(res.tables))
      .catch(() => {});

  const refreshOrders = () =>
    api<{ orders: OrderRecord[]; serviceRequests: ServiceRequestItem[] }>('/api/portal/orders?limit=100')
      .then((res) => {
        setOrders(res.orders);
        setServiceRequests(res.serviceRequests);
      })
      .catch(() => {});

  const refreshAll = () => {
    refreshMenu();
    refreshTables();
    refreshOrders();
  };

  useEffect(() => {
    refreshAll();
    // Subscribe to tenant-isolated SSE stream for live QR/POS/KDS updates
    const es = new EventSource('/api/portal/stream', { withCredentials: true });
    es.addEventListener('connected', () => setLiveConnected(true));
    es.addEventListener('order.created', () => refreshOrders());
    es.addEventListener('order.updated', () => refreshOrders());
    es.addEventListener('service.requested', () => refreshOrders());
    es.addEventListener('service.resolved', () => refreshOrders());
    es.onerror = () => setLiveConnected(false);
    return () => es.close();
  }, [rest.id]);

  const handlePinSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    try {
      const res = await api<{ activeStaff: AuthState['activeStaff'] }>('/api/auth/pin-switch', {
        method: 'POST',
        body: JSON.stringify({ pin: pinInput }),
      });
      onAuthChange({ ...auth, activeStaff: res.activeStaff });
      setPinModal(false);
      setPinInput('');
    } catch (err) {
      setPinError(err instanceof ApiError ? err.message : 'PIN switch failed');
    }
  };

  const exitImpersonation = async () => {
    await api('/api/auth/exit-impersonation', { method: 'POST' });
    const me = await api<AuthState>('/api/auth/me');
    onAuthChange(me);
    onNavigate('/admin');
  };

  const openOrderCount = orders.filter((o) => o.status === 'received' || o.status === 'preparing').length;

  const navItems: Array<{ id: PortalTabId; label: string; icon: typeof LayoutDashboard; badge?: number; locked?: boolean }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'pos', label: 'Lite Web POS', icon: MonitorSmartphone, locked: !caps.pos },
    { id: 'kds', label: 'Kitchen (KDS)', icon: ChefHat, badge: openOrderCount || undefined, locked: !caps.kds },
    { id: 'menu', label: 'Menu Builder', icon: UtensilsCrossed },
    { id: 'tables', label: 'Tables & QRs', icon: QrCode },
    { id: 'analytics', label: 'Analytics', icon: BarChart3, locked: !caps.analytics },
    { id: 'staff', label: 'Staff & Audit', icon: Users },
    { id: 'settings', label: 'Settings & MFA', icon: Settings },
  ];

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-stone-200/80">
        <BrandLogo size="sm" />
        <div className="mt-3 p-2.5 rounded-xl bg-stone-100 border border-stone-200/80">
          <div className="text-xs font-extrabold text-stone-900 truncate">{rest.name}</div>
          <div className="flex items-center justify-between mt-1">
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-orange-100 text-orange-800">
              {rest.plan}{rest.posAnalyticsAddon ? ' + POS' : ''}
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-stone-500">
              <span className={`w-1.5 h-1.5 rounded-full ${liveConnected ? 'bg-emerald-500' : 'bg-amber-400'}`} />
              {liveConnected ? 'Live' : 'Sync'}
            </span>
          </div>
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems.map((n) => {
          const Icon = n.icon;
          const active = tab === n.id;
          return (
            <button
              key={n.id}
              type="button"
              onClick={() => { setTab(n.id); setMobileNav(false); }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold transition cursor-pointer ${
                active ? 'bg-stone-900 text-white shadow-sm' : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Icon className="w-4 h-4" />
                {n.label}
              </span>
              {n.badge !== undefined && (
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${active ? 'bg-orange-500 text-white' : 'bg-orange-100 text-orange-800'}`}>
                  {n.badge}
                </span>
              )}
              {n.locked && <span className="text-[10px] font-semibold text-stone-400">Locked</span>}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-stone-200/80 space-y-2">
        <button
          type="button"
          onClick={() => { setPinError(''); setPinInput(''); setPinModal(true); }}
          className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 hover:bg-stone-100 text-left cursor-pointer"
        >
          <div>
            <div className="text-xs font-bold text-stone-900">{auth.activeStaff.name}</div>
            <div className="text-[10px] uppercase font-bold text-orange-700">{auth.activeStaff.role}</div>
          </div>
          <KeyRound className="w-4 h-4 text-stone-400" />
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-semibold text-stone-500 hover:bg-red-50 hover:text-red-700 transition cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" /> Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-stone-100 flex flex-col">
      {auth.impersonatedBy && (
        <div className="bg-amber-500 text-stone-950 px-4 py-2 text-xs font-bold flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4" /> Super-Admin Support Mode: viewing {rest.name} (audited)
          </span>
          <button
            type="button"
            onClick={exitImpersonation}
            className="px-3 py-1 rounded-lg bg-stone-950 text-white text-xs font-bold cursor-pointer"
          >
            Return to Super-Admin
          </button>
        </div>
      )}

      <div className="flex-1 flex">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-64 bg-white border-r border-stone-200 shrink-0 h-screen sticky top-0">
          {SidebarContent}
        </aside>

        {/* Mobile Nav Drawer */}
        {mobileNav && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="w-64 bg-white h-full shadow-2xl">{SidebarContent}</div>
            <div className="flex-1 bg-stone-950/50" onClick={() => setMobileNav(false)}>
              <button type="button" className="p-3 m-3 rounded-xl bg-white text-stone-900">
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}

        {/* Main Workspace */}
        <div className="flex-1 min-w-0 flex flex-col">
          <header className="lg:hidden bg-white border-b border-stone-200 px-4 h-14 flex items-center justify-between sticky top-0 z-20">
            <button type="button" onClick={() => setMobileNav(true)} className="p-1.5 rounded-lg hover:bg-stone-100">
              <MenuIcon className="w-5 h-5" />
            </button>
            <span className="font-bold text-sm">{rest.name}</span>
            <button
              type="button"
              onClick={() => setPinModal(true)}
              className="px-2.5 py-1 rounded-lg bg-stone-100 text-[11px] font-bold"
            >
              PIN
            </button>
          </header>

          <main className="flex-1 p-4 pb-24 lg:p-6 lg:pb-6 max-w-[1400px] w-full mx-auto">
            <Suspense
              fallback={
                <div className="py-20 flex flex-col items-center gap-2 text-stone-400">
                  <div className="w-7 h-7 border-[3px] border-orange-600 border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs font-semibold">Loading view…</span>
                </div>
              }
            >
              {tab === 'overview' && (
                <OverviewTab
                  auth={auth}
                  orders={orders}
                  tables={tables}
                  items={items}
                  serviceRequests={serviceRequests}
                  onNavigateTab={setTab}
                  onResolveRequest={async (id) => {
                    await api(`/api/portal/service-requests/${id}/resolve`, { method: 'PATCH' });
                    refreshOrders();
                  }}
                />
              )}
              {tab === 'pos' && (
                <PosTab
                  auth={auth}
                  categories={categories}
                  items={items}
                  tables={tables}
                  onOrderCreated={refreshOrders}
                  onNavigateTab={setTab}
                />
              )}
              {tab === 'kds' && (
                <KdsTab
                  auth={auth}
                  orders={orders}
                  serviceRequests={serviceRequests}
                  onRefresh={refreshOrders}
                  onNavigateTab={setTab}
                />
              )}
              {tab === 'menu' && (
                <MenuTab
                  auth={auth}
                  categories={categories}
                  items={items}
                  onRefresh={refreshMenu}
                />
              )}
              {tab === 'tables' && (
                <TablesTab
                  auth={auth}
                  tables={tables}
                  onRefresh={refreshTables}
                />
              )}
              {tab === 'analytics' && (
                <AnalyticsTab auth={auth} onNavigateTab={setTab} />
              )}
              {tab === 'staff' && <StaffTab auth={auth} />}
              {tab === 'settings' && (
                <SettingsTab
                  auth={auth}
                  onUpdated={async () => {
                    const me = await api<AuthState>('/api/auth/me');
                    onAuthChange(me);
                  }}
                />
              )}
            </Suspense>
          </main>

          {/* Native-feeling Mobile Bottom Tab Bar (one-thumb navigation!) */}
          <nav
            aria-label="Mobile portal navigation"
            className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-stone-200 flex items-stretch justify-around px-1 safe-bottom pt-1"
          >
            {([
              { id: 'overview', label: 'Home', icon: LayoutDashboard },
              { id: 'pos', label: 'POS', icon: MonitorSmartphone },
              { id: 'kds', label: 'Kitchen', icon: ChefHat, badge: openOrderCount || undefined },
              { id: 'menu', label: 'Menu', icon: UtensilsCrossed },
            ] as const).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`tap-scale relative flex-1 min-h-[50px] flex flex-col items-center justify-center gap-0.5 rounded-xl cursor-pointer ${
                    active ? 'text-orange-600' : 'text-stone-500'
                  }`}
                >
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.5]' : ''}`} />
                  <span className="text-[10px] font-bold">{item.label}</span>
                  {'badge' in item && item.badge !== undefined && (
                    <span className="absolute top-1 right-1/4 min-w-[16px] h-4 px-1 rounded-full bg-orange-600 text-white text-[9px] font-extrabold flex items-center justify-center">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileNav(true)}
              className={`tap-scale flex-1 min-h-[50px] flex flex-col items-center justify-center gap-0.5 rounded-xl cursor-pointer ${
                ['tables', 'analytics', 'staff', 'settings'].includes(tab) ? 'text-orange-600' : 'text-stone-500'
              }`}
            >
              <MenuIcon className="w-5 h-5" />
              <span className="text-[10px] font-bold">More</span>
            </button>
          </nav>
        </div>
      </div>

      {/* Fast Staff PIN Switch Modal */}
      <Modal
        open={pinModal}
        onClose={() => setPinModal(false)}
        title="Switch Active Staff (PIN)"
        subtitle="Shared counter tablets stay accountable to the exact cashier/manager."
        maxWidth="max-w-sm"
      >
        <form onSubmit={handlePinSwitch} className="space-y-4">
          {pinError && <div className="p-2.5 rounded-xl bg-red-50 text-xs font-semibold text-red-700">{pinError}</div>}
          <input
            type="password"
            inputMode="numeric"
            autoFocus
            maxLength={6}
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
            placeholder="••••"
            className="w-full py-3 rounded-xl border border-stone-300 text-center text-2xl tracking-[0.5em] font-mono"
          />
          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', '⌫'].map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  if (k === 'Clear') setPinInput('');
                  else if (k === '⌫') setPinInput((p) => p.slice(0, -1));
                  else if (pinInput.length < 6) setPinInput((p) => p + k);
                }}
                className="py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 font-bold text-sm cursor-pointer"
              >
                {k}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-stone-400 text-center">Demo PINs: 1111 Owner · 2222 Mgr · 3333 Cashier · 4444 Kitchen</p>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-stone-900 text-white font-bold text-sm cursor-pointer">
            Switch Staff Member
          </button>
        </form>
      </Modal>
    </div>
  );
}
