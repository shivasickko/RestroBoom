import { useEffect, useMemo, useState } from 'react';
import { Lock, Minus, Plus, Printer, RefreshCw, Search, Trash2, WifiOff } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { api, ApiError } from '../../lib/api';
import { formatMoney, makeIdempotencyKey } from '../../lib/format';
import { enqueueOfflineOrder, getQueuedOrders, removeQueuedOrder, type QueuedPosOrder } from '../../lib/offlineQueue';
import type { AuthState, MenuCategory, MenuItem, OrderRecord } from '../../types';
import type { PortalTabId, TableItem } from './PortalLayout';

interface PosLine {
  item: MenuItem;
  quantity: number;
}

export function PosTab({
  auth,
  categories,
  items,
  tables,
  onOrderCreated,
  onNavigateTab,
}: {
  auth: AuthState;
  categories: MenuCategory[];
  items: MenuItem[];
  tables: TableItem[];
  onOrderCreated: () => void;
  onNavigateTab: (t: PortalTabId) => void;
}) {
  const rest = auth.restaurant!;
  const [channel, setChannel] = useState<'pos' | 'takeaway'>('pos');
  const [selectedTableId, setSelectedTableId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi' | 'card' | 'split'>('upi');
  const [discountMajor, setDiscountMajor] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [cart, setCart] = useState<PosLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<OrderRecord | null>(null);
  const [queued, setQueued] = useState<QueuedPosOrder[]>(() => getQueuedOrders());
  const [syncing, setSyncing] = useState(false);
  const [mobileBillOpen, setMobileBillOpen] = useState(false);

  useEffect(() => {
    const syncHandler = () => {
      if (navigator.onLine) void flushQueue();
    };
    window.addEventListener('online', syncHandler);
    return () => window.removeEventListener('online', syncHandler);
  }, []);

  if (!auth.capabilities?.pos) {
    return (
      <div className="max-w-lg mx-auto my-12 bg-white rounded-3xl border border-stone-200 p-8 text-center">
        <Lock className="w-10 h-10 text-orange-600 mx-auto mb-3" />
        <h2 className="text-xl font-extrabold text-stone-900">Lite Web POS is Locked</h2>
        <p className="text-sm text-stone-600 mt-2 mb-6">
          Your current <strong>{rest.plan.toUpperCase()}</strong> plan is menu-only. Ask the platform admin to enable the <strong>Starter POS + Analytics Add-on</strong> or upgrade to <strong>Pro</strong>.
        </p>
        <button
          type="button"
          onClick={() => onNavigateTab('settings')}
          className="px-5 py-2.5 rounded-xl bg-stone-900 text-white text-sm font-bold cursor-pointer"
        >
          View Plan Details
        </button>
      </div>
    );
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (!it.available) return false;
      if (catFilter !== 'all' && it.categoryId !== catFilter) return false;
      if (q && !it.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, search, catFilter]);

  const addItem = (item: MenuItem) => {
    setCart((prev) => {
      const idx = prev.findIndex((p) => p.item.id === item.id);
      if (idx >= 0) {
        return prev.map((p, i) => (i === idx ? { ...p, quantity: p.quantity + 1 } : p));
      }
      return [...prev, { item, quantity: 1 }];
    });
  };

  const updateQty = (id: string, delta: number) => {
    setCart((prev) =>
      prev.map((p) => (p.item.id === id ? { ...p, quantity: p.quantity + delta } : p)).filter((p) => p.quantity > 0)
    );
  };

  const subtotalMinor = cart.reduce((s, p) => s + p.item.priceMinor * p.quantity, 0);
  const discountMinor = Math.max(0, Math.min(subtotalMinor, Math.round((Number(discountMajor) || 0) * 100)));
  const taxableMinor = Math.max(0, subtotalMinor - discountMinor);
  const scMinor = Math.round((taxableMinor * rest.serviceChargeBps) / 10_000);
  const taxMinor = Math.round(((taxableMinor + scMinor) * rest.taxRateBps) / 10_000);
  const totalMinor = taxableMinor + scMinor + taxMinor;
  const cartCount = cart.reduce((s, p) => s + p.quantity, 0);

  const flushQueue = async () => {
    const list = getQueuedOrders();
    if (!list.length) return;
    setSyncing(true);
    for (const q of list) {
      try {
        await api('/api/portal/pos/orders', { method: 'POST', body: JSON.stringify(q.payload) });
        removeQueuedOrder(q.idempotencyKey);
      } catch {
        break;
      }
    }
    setQueued(getQueuedOrders());
    setSyncing(false);
    onOrderCreated();
  };

  const handleCheckout = async () => {
    if (!cart.length) return;
    setBusy(true);
    setError('');
    const idempotencyKey = makeIdempotencyKey('pos');
    const selectedTable = tables.find((t) => t.id === selectedTableId);
    const payload = {
      idempotencyKey,
      channel,
      tableId: channel === 'pos' && selectedTableId ? selectedTableId : null,
      tableLabel: channel === 'takeaway' ? 'Takeaway' : selectedTable?.label || 'Counter',
      paymentMethod,
      paymentStatus: 'paid',
      discountMinor,
      discountReason,
      customerName,
      items: cart.map((c) => ({ menuItemId: c.item.id, quantity: c.quantity })),
    };

    try {
      const res = await api<{ order: OrderRecord }>('/api/portal/pos/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setReceipt(res.order);
      setCart([]);
      setMobileBillOpen(false);
      setDiscountMajor('');
      setDiscountReason('');
      setCustomerName('');
      onOrderCreated();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        // Network dropped: safely buffer locally with idempotency key!
        enqueueOfflineOrder({
          idempotencyKey,
          queuedAt: new Date().toISOString(),
          payload,
          displayTotalMinor: totalMinor,
          label: payload.tableLabel,
        });
        setQueued(getQueuedOrders());
        setCart([]);
        setMobileBillOpen(false);
        setError('Offline detected! Bill saved to local queue and will auto-sync when internet returns.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-950">Lite Web POS</h1>
          <p className="text-xs text-stone-500">Cashier billing terminal · PWA offline-safe · Instant tax &amp; invoice numbering</p>
        </div>
        {queued.length > 0 && (
          <button
            type="button"
            onClick={flushQueue}
            disabled={syncing}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold cursor-pointer"
          >
            <WifiOff className="w-3.5 h-3.5" />
            {queued.length} Offline Bill(s) Pending
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left: Item Grid */}
        <div className="lg:col-span-8 space-y-3">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search dish to tap…"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-stone-200 text-sm"
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="px-3 py-2.5 rounded-xl bg-white border border-stone-200 text-sm font-medium"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pb-20 lg:pb-0">
            {filtered.map((it) => {
              const inCart = cart.find((c) => c.item.id === it.id)?.quantity || 0;
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => addItem(it)}
                  className={`tap-scale menu-card-opt text-left bg-white rounded-2xl border p-3.5 min-h-[104px] hover:border-orange-400 transition relative cursor-pointer ${
                    inCart ? 'border-orange-500 ring-2 ring-orange-500/20' : 'border-stone-200'
                  }`}
                >
                  {inCart > 0 && (
                    <span className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-orange-600 text-white text-xs font-extrabold flex items-center justify-center shadow-xs">
                      {inCart}
                    </span>
                  )}
                  <span className={`inline-block w-2.5 h-2.5 rounded-full mb-2 ${it.isVeg ? 'bg-emerald-500' : 'bg-red-500'}`} />
                  <div className="text-sm font-bold text-stone-900 leading-snug line-clamp-2 min-h-[2.4rem]">{it.name}</div>
                  <div className="text-sm font-black text-orange-700 mt-1.5">{formatMoney(it.priceMinor, rest.currency)}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Current Bill (sticky sidebar on desktop, bottom sheet on phone!) */}
        <div className="hidden lg:block lg:col-span-4 bg-white rounded-2xl border border-stone-200 shadow-sm p-4 space-y-4 sticky top-4">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-stone-900">Current Bill</h2>
            {cart.length > 0 && (
              <button type="button" onClick={() => setCart([])} className="text-xs font-semibold text-red-600 hover:underline inline-flex items-center gap-1 cursor-pointer">
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5 bg-stone-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setChannel('pos')}
              className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer ${channel === 'pos' ? 'bg-white shadow-xs text-stone-900' : 'text-stone-500'}`}
            >
              Dine-in / Counter
            </button>
            <button
              type="button"
              onClick={() => setChannel('takeaway')}
              className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer ${channel === 'takeaway' ? 'bg-white shadow-xs text-stone-900' : 'text-stone-500'}`}
            >
              Takeaway
            </button>
          </div>

          {channel === 'pos' && (
            <select
              value={selectedTableId}
              onChange={(e) => setSelectedTableId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
            >
              <option value="">Walk-in Counter</option>
              {tables.map((t) => <option key={t.id} value={t.id}>{t.label} ({t.code})</option>)}
            </select>
          )}

          <div className="max-h-56 overflow-y-auto divide-y divide-stone-100">
            {cart.map((c) => (
              <div key={c.item.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-stone-900 truncate">{c.item.name}</div>
                  <div className="text-[11px] text-stone-500">{formatMoney(c.item.priceMinor * c.quantity, rest.currency)}</div>
                </div>
                <div className="inline-flex items-center gap-1.5 border border-stone-200 rounded-lg p-0.5 shrink-0">
                  <button type="button" onClick={() => updateQty(c.item.id, -1)} className="p-1 hover:bg-stone-100 rounded cursor-pointer"><Minus className="w-3 h-3" /></button>
                  <span className="text-xs font-bold w-4 text-center">{c.quantity}</span>
                  <button type="button" onClick={() => updateQty(c.item.id, 1)} className="p-1 hover:bg-stone-100 rounded cursor-pointer"><Plus className="w-3 h-3" /></button>
                </div>
              </div>
            ))}
            {cart.length === 0 && (
              <p className="py-8 text-center text-xs text-stone-400">Tap menu items to start billing.</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min="0"
              value={discountMajor}
              onChange={(e) => setDiscountMajor(e.target.value)}
              placeholder={`Discount (${rest.currency})`}
              className="px-3 py-2 rounded-xl border border-stone-200 text-xs"
            />
            <input
              value={discountReason}
              onChange={(e) => setDiscountReason(e.target.value)}
              placeholder="Reason (logged)"
              className="px-3 py-2 rounded-xl border border-stone-200 text-xs"
            />
          </div>

          <input
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="Customer name (optional)"
            className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs"
          />

          <div>
            <div className="text-[11px] font-bold text-stone-500 uppercase mb-1.5">Payment Method</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['upi', 'cash', 'card', 'split'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethod(m)}
                  className={`py-1.5 rounded-lg border text-xs font-bold uppercase cursor-pointer ${
                    paymentMethod === m ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-600 border-stone-200'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-stone-50 rounded-xl p-3 space-y-1 text-xs">
            <div className="flex justify-between text-stone-600"><span>Subtotal</span><span>{formatMoney(subtotalMinor, rest.currency)}</span></div>
            {discountMinor > 0 && (
              <div className="flex justify-between text-emerald-700"><span>Discount</span><span>-{formatMoney(discountMinor, rest.currency)}</span></div>
            )}
            {scMinor > 0 && (
              <div className="flex justify-between text-stone-600"><span>Service ({rest.serviceChargeBps / 100}%)</span><span>{formatMoney(scMinor, rest.currency)}</span></div>
            )}
            <div className="flex justify-between text-stone-600"><span>Tax / GST ({rest.taxRateBps / 100}%)</span><span>{formatMoney(taxMinor, rest.currency)}</span></div>
            <div className="flex justify-between text-base font-black text-stone-950 pt-1.5 border-t border-stone-200">
              <span>Total</span><span>{formatMoney(totalMinor, rest.currency)}</span>
            </div>
          </div>

          {error && <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">{error}</div>}

          <button
            type="button"
            disabled={busy || !cart.length}
            onClick={handleCheckout}
            className="tap-scale w-full py-3 rounded-xl bg-orange-600 text-white font-bold text-sm hover:bg-orange-700 disabled:opacity-50 transition cursor-pointer"
          >
            {busy ? 'Generating Invoice…' : `Collect ${formatMoney(totalMinor, rest.currency)} & Print Bill`}
          </button>
        </div>
      </div>

      {/* Mobile Floating Bill Bar (above Portal Bottom Tab Bar) */}
      {cartCount > 0 && (
        <div className="animate-pop-in lg:hidden fixed bottom-[76px] inset-x-4 z-20">
          <button
            type="button"
            onClick={() => setMobileBillOpen(true)}
            className="tap-scale w-full min-h-[52px] px-4 rounded-2xl bg-orange-600 text-white shadow-2xl flex items-center justify-between cursor-pointer"
          >
            <span className="text-xs font-bold">
              {cartCount} {cartCount === 1 ? 'item' : 'items'} in bill
            </span>
            <span className="text-sm font-black tabular-nums">
              Review &amp; Collect • {formatMoney(totalMinor, rest.currency)}
            </span>
          </button>
        </div>
      )}

      {/* Mobile Bill Checkout Bottom Sheet */}
      <Modal
        open={mobileBillOpen}
        onClose={() => setMobileBillOpen(false)}
        title={`Current Bill (${cartCount})`}
        subtitle="Verified GST calculation & sequential invoice"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1.5 bg-stone-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setChannel('pos')}
              className={`py-2 rounded-lg text-xs font-bold cursor-pointer ${channel === 'pos' ? 'bg-white shadow-xs text-stone-900' : 'text-stone-500'}`}
            >
              Dine-in / Counter
            </button>
            <button
              type="button"
              onClick={() => setChannel('takeaway')}
              className={`py-2 rounded-lg text-xs font-bold cursor-pointer ${channel === 'takeaway' ? 'bg-white shadow-xs text-stone-900' : 'text-stone-500'}`}
            >
              Takeaway
            </button>
          </div>
          {channel === 'pos' && (
            <select
              value={selectedTableId}
              onChange={(e) => setSelectedTableId(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-stone-200 text-sm bg-white"
            >
              <option value="">Walk-in Counter</option>
              {tables.map((t) => <option key={t.id} value={t.id}>{t.label} ({t.code})</option>)}
            </select>
          )}
          <div className="divide-y divide-stone-100 max-h-52 overflow-y-auto">
            {cart.map((c) => (
              <div key={c.item.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-stone-900 truncate">{c.item.name}</div>
                  <div className="text-xs text-stone-500 tabular-nums">{formatMoney(c.item.priceMinor * c.quantity, rest.currency)}</div>
                </div>
                <div className="inline-flex items-center gap-1 border border-stone-200 rounded-xl p-1 shrink-0">
                  <button type="button" onClick={() => updateQty(c.item.id, -1)} className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-stone-100 cursor-pointer"><Minus className="w-3.5 h-3.5" /></button>
                  <span className="text-xs font-extrabold w-5 text-center tabular-nums">{c.quantity}</span>
                  <button type="button" onClick={() => updateQty(c.item.id, 1)} className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-stone-100 cursor-pointer"><Plus className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {(['upi', 'cash', 'card', 'split'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPaymentMethod(m)}
                className={`min-h-[42px] rounded-xl border text-xs font-extrabold uppercase cursor-pointer ${
                  paymentMethod === m ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-600 border-stone-200'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min="0"
              value={discountMajor}
              onChange={(e) => setDiscountMajor(e.target.value)}
              placeholder={`Discount (${rest.currency})`}
              className="h-10 px-3 rounded-xl border border-stone-200 text-xs"
            />
            <input
              value={discountReason}
              onChange={(e) => setDiscountReason(e.target.value)}
              placeholder="Reason (logged)"
              className="h-10 px-3 rounded-xl border border-stone-200 text-xs"
            />
          </div>
          <div className="bg-stone-50 rounded-xl p-3 space-y-1 text-xs">
            <div className="flex justify-between text-stone-600"><span>Subtotal</span><span className="tabular-nums">{formatMoney(subtotalMinor, rest.currency)}</span></div>
            {discountMinor > 0 && <div className="flex justify-between text-emerald-700"><span>Discount</span><span className="tabular-nums">-{formatMoney(discountMinor, rest.currency)}</span></div>}
            <div className="flex justify-between text-stone-600"><span>Tax / GST ({rest.taxRateBps / 100}%)</span><span className="tabular-nums">{formatMoney(taxMinor, rest.currency)}</span></div>
            <div className="flex justify-between text-base font-black text-stone-950 pt-1.5 border-t border-stone-200">
              <span>Total</span><span className="tabular-nums">{formatMoney(totalMinor, rest.currency)}</span>
            </div>
          </div>
          {error && <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">{error}</div>}
          <button
            type="button"
            disabled={busy || !cart.length}
            onClick={handleCheckout}
            className="tap-scale w-full min-h-[50px] rounded-2xl bg-orange-600 text-white font-extrabold text-sm cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Generating Invoice…' : `Collect ${formatMoney(totalMinor, rest.currency)} & Print Bill`}
          </button>
        </div>
      </Modal>

      {/* Printable GST Thermal Receipt Modal */}
      <Modal
        open={Boolean(receipt)}
        onClose={() => setReceipt(null)}
        title="Bill Generated"
        subtitle="Sequential invoice saved & sent to Kitchen Display"
        maxWidth="max-w-sm"
      >
        {receipt && (
          <div className="space-y-4">
            <div className="font-mono text-xs bg-stone-50 border border-dashed border-stone-300 rounded-xl p-4 space-y-1.5">
              <div className="text-center font-bold text-sm">{rest.name}</div>
              {rest.address && <div className="text-center text-[10px] text-stone-500">{rest.address}</div>}
              {rest.gstNumber && <div className="text-center text-[10px] text-stone-600">GSTIN: {rest.gstNumber}</div>}
              <div className="border-t border-dashed border-stone-300 my-2 pt-2 flex justify-between">
                <span>Inv: {receipt.invoiceNumber}</span>
                <span>{receipt.tableLabel}</span>
              </div>
              <div className="border-t border-dashed border-stone-300 pt-2 space-y-1">
                {receipt.items.map((it, i) => (
                  <div key={i} className="flex justify-between">
                    <span>{it.quantity}× {it.name}</span>
                    <span>{formatMoney(it.lineTotalMinor, rest.currency)}</span>
                  </div>
                ))}
              </div>
              <div className="border-t border-dashed border-stone-300 pt-2 space-y-0.5">
                <div className="flex justify-between"><span>Subtotal</span><span>{formatMoney(receipt.subtotalMinor, rest.currency)}</span></div>
                {receipt.discountMinor > 0 && <div className="flex justify-between"><span>Discount</span><span>-{formatMoney(receipt.discountMinor, rest.currency)}</span></div>}
                <div className="flex justify-between"><span>GST / Tax</span><span>{formatMoney(receipt.taxMinor, rest.currency)}</span></div>
                <div className="flex justify-between font-bold text-sm pt-1 border-t border-stone-300">
                  <span>TOTAL</span><span>{formatMoney(receipt.totalMinor, rest.currency)}</span>
                </div>
                <div className="text-center text-[10px] pt-2 uppercase text-stone-500">
                  Paid via {receipt.paymentMethod} · Thank you!
                </div>
              </div>
            </div>
            <div className="no-print flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-bold cursor-pointer"
              >
                <Printer className="w-4 h-4" /> Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setReceipt(null)}
                className="px-4 py-2.5 rounded-xl border border-stone-200 text-xs font-bold cursor-pointer"
              >
                New Bill
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
