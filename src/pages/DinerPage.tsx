import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCircle2,
  Clock,
  Droplets,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Sparkles,
  Tag,
  Utensils,
} from 'lucide-react';
import { Modal } from '../components/Modal';
import { api, ApiError } from '../lib/api';
import { formatMoney, makeIdempotencyKey } from '../lib/format';
import type { MenuCategory, MenuItem } from '../types';

interface PublicRestaurant {
  slug: string;
  name: string;
  tagline: string;
  cuisine: string;
  address: string;
  phone: string;
  accentColor: string;
  currency: string;
  taxRateBps: number;
  serviceChargeBps: number;
  openingHours: string;
  plan: string;
  orderingEnabled: boolean;
  promosEnabled: boolean;
}

interface CartEntry {
  key: string;
  item: MenuItem;
  quantity: number;
  modifierOptionIds: string[];
  modifierLabels: string[];
  modifierExtraMinor: number;
  notes: string;
}

interface LiveOrder {
  id: string;
  invoiceNumber: string;
  tableLabel: string;
  status: string;
  paymentStatus: string;
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  serviceChargeMinor: number;
  totalMinor: number;
  items: Array<{ name: string; quantity: number; lineTotalMinor: number }>;
}

const ORDER_STEPS = [
  { id: 'received', label: 'Received' },
  { id: 'preparing', label: 'Preparing' },
  { id: 'ready', label: 'Ready' },
  { id: 'served', label: 'Served' },
];

export function DinerPage({ slug, onNavigate }: { slug: string; onNavigate: (path: string) => void }) {
  const params = new URLSearchParams(window.location.search);
  const tableCode = params.get('t') || '';
  const tableSig = params.get('sig') || '';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [restaurant, setRestaurant] = useState<PublicRestaurant | null>(null);
  const [table, setTable] = useState<{ id: string; code: string; label: string } | null>(null);
  const [signatureWarning, setSignatureWarning] = useState(false);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);

  const [activeCategory, setActiveCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [vegOnly, setVegOnly] = useState(false);

  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [modSelections, setModSelections] = useState<Record<string, string[]>>({});
  const [itemNotes, setItemNotes] = useState('');

  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [orderError, setOrderError] = useState('');

  const [activeOrder, setActiveOrder] = useState<LiveOrder | null>(null);
  const [serviceBanner, setServiceBanner] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    const qs = new URLSearchParams();
    if (tableCode) qs.set('t', tableCode);
    if (tableSig) qs.set('sig', tableSig);
    api<{
      restaurant: PublicRestaurant;
      table: { id: string; code: string; label: string } | null;
      signatureWarning: boolean;
      categories: MenuCategory[];
      items: MenuItem[];
    }>(`/api/public/menu/${slug}?${qs.toString()}`)
      .then((res) => {
        setRestaurant(res.restaurant);
        setTable(res.table);
        setSignatureWarning(res.signatureWarning);
        setCategories(res.categories);
        setItems(res.items);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load menu.'))
      .finally(() => setLoading(false));
  }, [slug, tableCode, tableSig]);

  // Poll live order status when tracking an order
  useEffect(() => {
    if (!activeOrder || activeOrder.status === 'served' || activeOrder.status === 'voided') return;
    const id = setInterval(() => {
      api<{ order: LiveOrder }>(`/api/public/menu/${slug}/orders/${activeOrder.id}`)
        .then((res) => setActiveOrder(res.order))
        .catch(() => {});
    }, 4000);
    return () => clearInterval(id);
  }, [activeOrder, slug]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (activeCategory !== 'all' && it.categoryId !== activeCategory) return false;
      if (vegOnly && !it.isVeg) return false;
      if (q && !`${it.name} ${it.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, activeCategory, vegOnly, search]);

  const openItemSheet = (item: MenuItem) => {
    if (!item.available) return;
    const defaults: Record<string, string[]> = {};
    for (const g of item.modifiers) {
      if (g.required && g.options.length > 0) {
        defaults[g.id] = [g.options[0].id];
      }
    }
    setModSelections(defaults);
    setItemNotes('');
    setSelectedItem(item);
  };

  const toggleMod = (groupId: string, optionId: string, multi?: boolean) => {
    setModSelections((prev) => {
      const current = prev[groupId] || [];
      if (multi) {
        return {
          ...prev,
          [groupId]: current.includes(optionId) ? current.filter((id) => id !== optionId) : [...current, optionId],
        };
      }
      return { ...prev, [groupId]: [optionId] };
    });
  };

  const addSelectedToCart = () => {
    if (!selectedItem) return;
    const modIds: string[] = [];
    const modLabels: string[] = [];
    let extra = 0;
    for (const g of selectedItem.modifiers) {
      const chosen = modSelections[g.id] || [];
      for (const opt of g.options) {
        if (chosen.includes(opt.id)) {
          modIds.push(opt.id);
          modLabels.push(opt.name);
          extra += opt.priceMinor;
        }
      }
    }
    const key = `${selectedItem.id}|${modIds.sort().join(',')}|${itemNotes.trim()}`;
    setCart((prev) => {
      const existing = prev.find((c) => c.key === key);
      if (existing) {
        return prev.map((c) => (c.key === key ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [...prev, { key, item: selectedItem, quantity: 1, modifierOptionIds: modIds, modifierLabels: modLabels, modifierExtraMinor: extra, notes: itemNotes.trim() }];
    });
    setSelectedItem(null);
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.key === key ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const cartSubtotalMinor = cart.reduce((sum, c) => sum + (c.item.priceMinor + c.modifierExtraMinor) * c.quantity, 0);
  const cartCount = cart.reduce((sum, c) => sum + c.quantity, 0);
  const estScMinor = restaurant ? Math.round((cartSubtotalMinor * restaurant.serviceChargeBps) / 10_000) : 0;
  const estTaxMinor = restaurant ? Math.round(((cartSubtotalMinor + estScMinor) * restaurant.taxRateBps) / 10_000) : 0;
  const estTotalMinor = cartSubtotalMinor + estScMinor + estTaxMinor;

  const canPlaceOrder = Boolean(restaurant?.orderingEnabled && table && !signatureWarning);

  const handlePlaceOrder = async () => {
    if (!restaurant || !table) return;
    setSubmitting(true);
    setOrderError('');
    try {
      const res = await api<{ order: LiveOrder }>(`/api/public/menu/${slug}/orders`, {
        method: 'POST',
        body: JSON.stringify({
          tableCode: table.code,
          tableSig,
          idempotencyKey: makeIdempotencyKey('qr'),
          customerName,
          notes: orderNotes,
          promoCode: promoCode.trim() || undefined,
          items: cart.map((c) => ({
            menuItemId: c.item.id,
            quantity: c.quantity,
            modifierOptionIds: c.modifierOptionIds,
            notes: c.notes,
          })),
        }),
      });
      setActiveOrder(res.order);
      setCart([]);
      setCartOpen(false);
      setPromoCode('');
      setOrderNotes('');
    } catch (err) {
      setOrderError(err instanceof ApiError ? err.message : 'Order failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const sendServiceRequest = async (type: 'waiter' | 'bill' | 'water') => {
    if (!table || !tableSig) return;
    try {
      await api(`/api/public/menu/${slug}/service-request`, {
        method: 'POST',
        body: JSON.stringify({ tableCode: table.code, tableSig, type }),
      });
      setServiceBanner(
        type === 'bill' ? 'Bill requested! Staff will bring it shortly.' :
        type === 'water' ? 'Water requested for your table.' :
        'Waiter notified and on the way!'
      );
      setTimeout(() => setServiceBanner(''), 4000);
    } catch (err) {
      setServiceBanner(err instanceof Error ? err.message : 'Unable to send request.');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-orange-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-medium text-stone-500">Loading menu…</p>
        </div>
      </div>
    );
  }

  if (error || !restaurant) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-stone-50">
        <div className="max-w-sm w-full bg-white rounded-3xl border border-stone-200 p-8 text-center shadow-sm">
          <AlertTriangle className="w-10 h-10 text-amber-600 mx-auto mb-3" />
          <h1 className="text-xl font-bold text-stone-900 mb-2">Menu Unavailable</h1>
          <p className="text-sm text-stone-600 mb-6">{error || 'This restaurant could not be found.'}</p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="px-5 py-2.5 rounded-xl bg-stone-900 text-white text-sm font-semibold cursor-pointer"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  const accent = restaurant.accentColor || '#c2410c';

  return (
    <div className="min-h-screen bg-[#fafaf9] pb-28">
      {/* Restaurant Hero Header */}
      <header className="text-white px-4 pt-5 pb-6 relative" style={{ background: `linear-gradient(135deg, #1c1917 0%, ${accent} 145%)` }}>
        <div className="max-w-2xl mx-auto">
          <div className="flex items-center justify-between mb-4">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-white/80 hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> RestroBoom
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="text-xs font-semibold text-white/90 hover:text-white px-2.5 py-1 rounded-full bg-white/15 border border-white/20 cursor-pointer"
              >
                Staff Login
              </button>
              {table ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm text-xs font-bold border border-white/25">
                <Utensils className="w-3.5 h-3.5" /> {table.label} &bull; Verified QR
              </span>
            ) : (
              <span className="px-3 py-1 rounded-full bg-black/30 text-xs font-medium">View-Only Menu</span>
            )}
            </div>
          </div>
          <h1 className="font-serif-display text-4xl leading-none mb-1.5">{restaurant.name}</h1>
          <p className="text-sm text-white/85">{restaurant.tagline}</p>
          <div className="flex flex-wrap items-center gap-3 text-xs text-white/75 mt-3">
            <span>{restaurant.cuisine}</span>
            <span>&bull;</span>
            <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> {restaurant.openingHours}</span>
          </div>

          {/* Quick table actions */}
          {canPlaceOrder && (
            <div className="grid grid-cols-3 gap-2 mt-4">
              <button
                type="button"
                onClick={() => sendServiceRequest('waiter')}
                className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold backdrop-blur-xs border border-white/20 cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" /> Call Waiter
              </button>
              <button
                type="button"
                onClick={() => sendServiceRequest('water')}
                className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold backdrop-blur-xs border border-white/20 cursor-pointer"
              >
                <Droplets className="w-3.5 h-3.5" /> Water
              </button>
              <button
                type="button"
                onClick={() => sendServiceRequest('bill')}
                className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold backdrop-blur-xs border border-white/20 cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" /> Request Bill
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-4 space-y-4">
        {signatureWarning && (
          <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <div>
              <strong>Unverified QR link.</strong> Ordering is disabled to prevent prank/spoof orders. Please scan the signed QR sticker directly on your table.
            </div>
          </div>
        )}

        {!restaurant.orderingEnabled && (
          <div className="rounded-2xl bg-stone-100 border border-stone-200 p-3.5 text-xs text-stone-700">
            <strong>Digital View-Only Menu ({restaurant.plan.toUpperCase()} Plan):</strong> Browse dishes below and place your order with our server.
          </div>
        )}

        {serviceBanner && (
          <div className="rounded-2xl bg-emerald-600 text-white px-4 py-3 text-sm font-semibold flex items-center gap-2 shadow-sm">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {serviceBanner}
          </div>
        )}

        {/* Active Live Order Tracker */}
        {activeOrder && (
          <div className="bg-white rounded-2xl border-2 p-4 shadow-sm" style={{ borderColor: accent }}>
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400">Live Order Tracker</div>
                <div className="font-extrabold text-stone-900">{activeOrder.invoiceNumber} &bull; {activeOrder.tableLabel}</div>
              </div>
              <span className="text-sm font-black" style={{ color: accent }}>
                {formatMoney(activeOrder.totalMinor, restaurant.currency)}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 mb-3">
              {ORDER_STEPS.map((st, idx) => {
                const curIdx = ORDER_STEPS.findIndex((x) => x.id === activeOrder.status);
                const done = curIdx >= idx;
                return (
                  <div key={st.id} className="text-center">
                    <div
                      className={`h-1.5 rounded-full mb-1.5 transition-all ${done ? '' : 'bg-stone-200'}`}
                      style={done ? { backgroundColor: accent } : undefined}
                    />
                    <span className={`text-[11px] font-semibold ${done ? 'text-stone-900' : 'text-stone-400'}`}>
                      {st.label}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="text-xs text-stone-500">
              {activeOrder.items.map((it) => `${it.quantity}× ${it.name}`).join(', ')}
            </div>
          </div>
        )}

        {/* Search & Filter */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes…"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-stone-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>
          <button
            type="button"
            onClick={() => setVegOnly((v) => !v)}
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold whitespace-nowrap transition cursor-pointer ${
              vegOnly ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-stone-700 border-stone-200'
            }`}
          >
            ● Veg Only
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setActiveCategory('all')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer ${
              activeCategory === 'all' ? 'text-white' : 'bg-white text-stone-600 border border-stone-200'
            }`}
            style={activeCategory === 'all' ? { backgroundColor: accent } : undefined}
          >
            All ({items.length})
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                activeCategory === cat.id ? 'text-white' : 'bg-white text-stone-600 border border-stone-200'
              }`}
              style={activeCategory === cat.id ? { backgroundColor: accent } : undefined}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {/* Menu Items */}
        <div className="space-y-3">
          {filteredItems.map((it) => (
            <div
              key={it.id}
              className={`bg-white rounded-2xl border border-stone-200 p-4 flex items-start justify-between gap-4 transition ${
                it.available ? 'hover:shadow-sm' : 'opacity-60'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <span
                    className={`w-3.5 h-3.5 rounded-xs border flex items-center justify-center shrink-0 ${
                      it.isVeg ? 'border-emerald-600' : 'border-red-600'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${it.isVeg ? 'bg-emerald-600' : 'bg-red-600'}`} />
                  </span>
                  {it.isBestseller && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded-md">
                      <Sparkles className="w-2.5 h-2.5" /> Bestseller
                    </span>
                  )}
                  {!it.available && (
                    <span className="text-[10px] font-bold uppercase text-red-700 bg-red-50 px-1.5 py-0.5 rounded-md">Sold Out</span>
                  )}
                </div>
                <h3 className="font-bold text-stone-900">{it.name}</h3>
                {it.description && <p className="text-xs text-stone-500 mt-0.5 leading-relaxed">{it.description}</p>}
                <div className="flex items-center gap-2.5 mt-2">
                  <span className="text-sm font-extrabold text-stone-900">
                    {formatMoney(it.priceMinor, restaurant.currency)}
                  </span>
                  {it.allergens && <span className="text-[11px] text-stone-400">Contains: {it.allergens}</span>}
                </div>
              </div>
              <div className="shrink-0 flex flex-col items-end gap-2">
                {canPlaceOrder && it.available && (
                  <button
                    type="button"
                    onClick={() => openItemSheet(it)}
                    className="px-4 py-2 rounded-xl text-white text-xs font-bold shadow-xs hover:opacity-90 transition cursor-pointer"
                    style={{ backgroundColor: accent }}
                  >
                    + Add
                  </button>
                )}
                {it.modifiers.length > 0 && it.available && (
                  <span className="text-[10px] text-stone-400 font-medium">Customizable</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </main>

      {/* Sticky Floating Cart Bar */}
      {canPlaceOrder && cartCount > 0 && (
        <div className="fixed bottom-4 inset-x-4 z-30 max-w-2xl mx-auto">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="w-full py-3.5 px-5 rounded-2xl text-white font-bold shadow-2xl flex items-center justify-between cursor-pointer"
            style={{ backgroundColor: accent }}
          >
            <span className="inline-flex items-center gap-2 text-sm">
              <ShoppingBag className="w-4 h-4" />
              {cartCount} {cartCount === 1 ? 'item' : 'items'}
            </span>
            <span className="text-sm">View Order &bull; {formatMoney(estTotalMinor, restaurant.currency)}</span>
          </button>
        </div>
      )}

      {/* Item Customization Modal */}
      <Modal
        open={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        title={selectedItem?.name || ''}
        subtitle={selectedItem ? formatMoney(selectedItem.priceMinor, restaurant.currency) : ''}
      >
        {selectedItem && (
          <div className="space-y-5">
            {selectedItem.description && <p className="text-sm text-stone-600">{selectedItem.description}</p>}
            {selectedItem.modifiers.map((g) => (
              <div key={g.id}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-bold text-stone-900">{g.name}</span>
                  <span className="text-[11px] font-semibold text-stone-400">
                    {g.required ? 'Required' : g.multi ? 'Select any' : 'Optional'}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {g.options.map((opt) => {
                    const checked = (modSelections[g.id] || []).includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleMod(g.id, opt.id, g.multi)}
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm flex items-center justify-between transition cursor-pointer ${
                          checked ? 'border-orange-500 bg-orange-50 text-orange-950 font-semibold' : 'border-stone-200 hover:bg-stone-50'
                        }`}
                      >
                        <span>{opt.name}</span>
                        <span className="text-xs font-bold text-stone-500">
                          {opt.priceMinor > 0 ? `+${formatMoney(opt.priceMinor, restaurant.currency)}` : 'Included'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div>
              <label className="text-xs font-bold text-stone-600 block mb-1.5">Kitchen note (optional)</label>
              <input
                type="text"
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
                placeholder="e.g., Less oil, no onion, extra lime"
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={addSelectedToCart}
              className="w-full py-3 rounded-xl text-white font-bold text-sm cursor-pointer"
              style={{ backgroundColor: accent }}
            >
              Add to Order
            </button>
          </div>
        )}
      </Modal>

      {/* Cart Checkout Modal */}
      <Modal
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title={`Your Order — ${table?.label || ''}`}
        subtitle="Totals are verified securely on the server when placed."
      >
        <div className="space-y-4">
          {orderError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">{orderError}</div>
          )}
          <div className="divide-y divide-stone-100">
            {cart.map((c) => (
              <div key={c.key} className="py-3 flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-stone-900">{c.item.name}</div>
                  {c.modifierLabels.length > 0 && (
                    <div className="text-xs text-stone-500">{c.modifierLabels.join(', ')}</div>
                  )}
                  {c.notes && <div className="text-[11px] italic text-stone-400">“{c.notes}”</div>}
                  <div className="text-xs font-semibold text-stone-700 mt-1">
                    {formatMoney((c.item.priceMinor + c.modifierExtraMinor) * c.quantity, restaurant.currency)}
                  </div>
                </div>
                <div className="inline-flex items-center gap-2 border border-stone-200 rounded-xl p-1">
                  <button type="button" onClick={() => updateCartQty(c.key, -1)} className="p-1 hover:bg-stone-100 rounded-lg cursor-pointer">
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-sm font-bold w-5 text-center">{c.quantity}</span>
                  <button type="button" onClick={() => updateCartQty(c.key, 1)} className="p-1 hover:bg-stone-100 rounded-lg cursor-pointer">
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2.5 pt-2">
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Your name (optional, for the table ticket)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm"
            />
            <input
              type="text"
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Order note (optional, e.g., serve starters together)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm"
            />
            {restaurant.promosEnabled && (
              <div className="relative">
                <Tag className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="Promo code (try ROYAL15)"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-stone-200 text-sm uppercase"
                />
              </div>
            )}
          </div>

          <div className="bg-stone-50 rounded-xl p-3.5 space-y-1.5 text-sm">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal</span>
              <span>{formatMoney(cartSubtotalMinor, restaurant.currency)}</span>
            </div>
            {estScMinor > 0 && (
              <div className="flex justify-between text-stone-600">
                <span>Service charge ({restaurant.serviceChargeBps / 100}%)</span>
                <span>{formatMoney(estScMinor, restaurant.currency)}</span>
              </div>
            )}
            <div className="flex justify-between text-stone-600">
              <span>Tax / GST ({restaurant.taxRateBps / 100}%)</span>
              <span>{formatMoney(estTaxMinor, restaurant.currency)}</span>
            </div>
            <div className="flex justify-between font-extrabold text-stone-900 pt-1.5 border-t border-stone-200">
              <span>Total (Pay at table / counter)</span>
              <span>{formatMoney(estTotalMinor, restaurant.currency)}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting || cart.length === 0}
            onClick={handlePlaceOrder}
            className="w-full py-3.5 rounded-xl text-white font-bold text-sm disabled:opacity-50 cursor-pointer"
            style={{ backgroundColor: accent }}
          >
            {submitting ? 'Sending to Kitchen…' : `Place Order • ${formatMoney(estTotalMinor, restaurant.currency)}`}
          </button>
        </div>
      </Modal>
    </div>
  );
}
