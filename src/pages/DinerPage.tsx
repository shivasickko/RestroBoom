import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  Droplets,
  Flame,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Sparkles,
  Tag,
  Utensils,
  X,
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

const VegDot = memo(function VegDot({ isVeg }: { isVeg: boolean }) {
  return (
    <span
      className={`w-3.5 h-3.5 rounded-[3px] border-[1.5px] flex items-center justify-center shrink-0 ${
        isVeg ? 'border-emerald-600' : 'border-red-600'
      }`}
      aria-label={isVeg ? 'Vegetarian' : 'Non-vegetarian'}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${isVeg ? 'bg-emerald-600' : 'bg-red-600'}`} />
    </span>
  );
});

const MenuDishCard = memo(function MenuDishCard({
  item,
  currency,
  accent,
  canPlaceOrder,
  qtyInCart,
  onQuickAdd,
  onDecrement,
  onOpenCustomize,
}: {
  item: MenuItem;
  currency: string;
  accent: string;
  canPlaceOrder: boolean;
  qtyInCart: number;
  onQuickAdd: (item: MenuItem) => void;
  onDecrement: (item: MenuItem) => void;
  onOpenCustomize: (item: MenuItem) => void;
}) {
  const hasModifiers = item.modifiers.length > 0;
  const priceText = formatMoney(item.priceMinor, currency);

  return (
    <article
      className={`menu-card-opt bg-white rounded-2xl border p-4 flex items-center justify-between gap-3.5 transition-colors ${
        qtyInCart > 0
          ? 'border-orange-300 bg-orange-50/20'
          : item.available
          ? 'border-stone-200/90'
          : 'border-stone-200/60 opacity-60'
      }`}
    >
      <div
        className={`min-w-0 flex-1 ${canPlaceOrder && item.available ? 'cursor-pointer' : ''}`}
        onClick={() => canPlaceOrder && item.available && onOpenCustomize(item)}
      >
        <div className="flex items-center gap-2 mb-1">
          <VegDot isVeg={item.isVeg} />
          {item.isBestseller && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded-md">
              <Sparkles className="w-2.5 h-2.5" /> Bestseller
            </span>
          )}
          {!item.available && (
            <span className="text-[10px] font-bold uppercase text-red-700 bg-red-50 px-1.5 py-0.5 rounded-md">
              Sold Out
            </span>
          )}
        </div>
        <h3 className="font-bold text-[15px] text-stone-900 leading-snug">{item.name}</h3>
        {item.description && (
          <p className="text-xs text-stone-500 mt-0.5 leading-relaxed line-clamp-2">{item.description}</p>
        )}
        <div className="flex flex-wrap items-center gap-2 mt-2">
          <span className="text-[15px] font-extrabold text-stone-950">{priceText}</span>
          {item.prepMinutes > 0 && item.available && (
            <span className="inline-flex items-center gap-0.5 text-[11px] text-stone-400">
              <Clock className="w-3 h-3" /> {item.prepMinutes}m
            </span>
          )}
          {item.allergens && (
            <span className="text-[11px] text-stone-400 truncate max-w-[160px]">· {item.allergens}</span>
          )}
        </div>
      </div>

      {canPlaceOrder && item.available && (
        <div className="shrink-0 flex flex-col items-center gap-1">
          {qtyInCart > 0 && !hasModifiers ? (
            <div
              className="inline-flex items-center rounded-xl text-white shadow-sm overflow-hidden"
              style={{ backgroundColor: accent }}
            >
              <button
                type="button"
                aria-label={`Remove one ${item.name}`}
                onClick={() => onDecrement(item)}
                className="tap-scale w-9 h-9 flex items-center justify-center hover:bg-black/10 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5 stroke-[2.75]" />
              </button>
              <span className="w-6 text-center text-sm font-extrabold tabular-nums">{qtyInCart}</span>
              <button
                type="button"
                aria-label={`Add one more ${item.name}`}
                onClick={() => onQuickAdd(item)}
                className="tap-scale w-9 h-9 flex items-center justify-center hover:bg-black/10 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => (hasModifiers ? onOpenCustomize(item) : onQuickAdd(item))}
              className="tap-scale min-w-[78px] h-9 px-3.5 rounded-xl font-extrabold text-xs uppercase tracking-wide border-2 transition cursor-pointer flex items-center justify-center gap-1"
              style={
                qtyInCart > 0
                  ? { backgroundColor: accent, borderColor: accent, color: '#fff' }
                  : { backgroundColor: '#fff', borderColor: accent, color: accent }
              }
            >
              {qtyInCart > 0 ? `${qtyInCart} · +` : '+ Add'}
            </button>
          )}
          {hasModifiers && (
            <span className="text-[10px] text-stone-400 font-medium">Custom</span>
          )}
        </div>
      )}
    </article>
  );
});

export function DinerPage({ slug, onNavigate }: { slug: string; onNavigate: (path: string) => void }) {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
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
    }, 4500);
    return () => clearInterval(id);
  }, [activeOrder, slug]);

  // Precompute qty per menu item id so each memoized card stays crisp
  const itemQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of cart) {
      map.set(c.item.id, (map.get(c.item.id) || 0) + c.quantity);
    }
    return map;
  }, [cart]);

  const categoryCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of items) {
      if (vegOnly && !it.isVeg) continue;
      map.set(it.categoryId, (map.get(it.categoryId) || 0) + 1);
    }
    return map;
  }, [items, vegOnly]);

  const bestsellers = useMemo(
    () => items.filter((it) => it.isBestseller && it.available && (!vegOnly || it.isVeg)).slice(0, 8),
    [items, vegOnly]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (activeCategory !== 'all' && it.categoryId !== activeCategory) return false;
      if (vegOnly && !it.isVeg) return false;
      if (q && !`${it.name} ${it.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, activeCategory, vegOnly, search]);

  const groupedSections = useMemo(() => {
    const groups: Array<{ category: MenuCategory; list: MenuItem[] }> = [];
    for (const cat of categories) {
      const list = filteredItems.filter((it) => it.categoryId === cat.id);
      if (list.length > 0) groups.push({ category: cat, list });
    }
    return groups;
  }, [categories, filteredItems]);

  const openItemSheet = useCallback((item: MenuItem) => {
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
  }, []);

  const quickAddItem = useCallback((item: MenuItem) => {
    if (!item.available) return;
    const key = `${item.id}||`;
    setCart((prev) => {
      const existing = prev.find((c) => c.key === key);
      if (existing) {
        return prev.map((c) => (c.key === key ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [
        ...prev,
        { key, item, quantity: 1, modifierOptionIds: [], modifierLabels: [], modifierExtraMinor: 0, notes: '' },
      ];
    });
  }, []);

  const decrementSimpleItem = useCallback((item: MenuItem) => {
    const key = `${item.id}||`;
    setCart((prev) =>
      prev.map((c) => (c.key === key ? { ...c, quantity: c.quantity - 1 } : c)).filter((c) => c.quantity > 0)
    );
  }, []);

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

  const selectedModExtraMinor = useMemo(() => {
    if (!selectedItem) return 0;
    let extra = 0;
    for (const g of selectedItem.modifiers) {
      const chosen = modSelections[g.id] || [];
      for (const opt of g.options) {
        if (chosen.includes(opt.id)) extra += opt.priceMinor;
      }
    }
    return extra;
  }, [selectedItem, modSelections]);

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
      return [
        ...prev,
        {
          key,
          item: selectedItem,
          quantity: 1,
          modifierOptionIds: modIds,
          modifierLabels: modLabels,
          modifierExtraMinor: extra,
          notes: itemNotes.trim(),
        },
      ];
    });
    setSelectedItem(null);
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev.map((c) => (c.key === key ? { ...c, quantity: c.quantity + delta } : c)).filter((c) => c.quantity > 0)
    );
  };

  const cartSubtotalMinor = useMemo(
    () => cart.reduce((sum, c) => sum + (c.item.priceMinor + c.modifierExtraMinor) * c.quantity, 0),
    [cart]
  );
  const cartCount = useMemo(() => cart.reduce((sum, c) => sum + c.quantity, 0), [cart]);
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
      window.scrollTo({ top: 0, behavior: 'smooth' });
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
        type === 'bill'
          ? 'Bill requested! Staff will bring it shortly.'
          : type === 'water'
          ? 'Fresh water is on the way to your table.'
          : 'Waiter notified and heading over!'
      );
      setTimeout(() => setServiceBanner(''), 4000);
    } catch (err) {
      setServiceBanner(err instanceof Error ? err.message : 'Unable to send request.');
    }
  };

  // Menu-shaped skeleton loader eliminates jarring blank flash & CLS on mobile networks
  if (loading) {
    return (
      <div className="min-h-screen bg-[#fafaf9]">
        <div className="h-44 skeleton-shimmer" />
        <div className="max-w-2xl mx-auto px-4 pt-4 space-y-3">
          <div className="h-11 rounded-xl skeleton-shimmer" />
          <div className="flex gap-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-8 w-20 rounded-full skeleton-shimmer shrink-0" />
            ))}
          </div>
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 rounded-2xl skeleton-shimmer" />
          ))}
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
            className="tap-scale px-5 py-3 rounded-xl bg-stone-900 text-white text-sm font-bold cursor-pointer"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  const accent = restaurant.accentColor || '#c2410c';
  const showBestsellers = activeCategory === 'all' && !search.trim() && bestsellers.length > 0;

  return (
    <div className="min-h-screen bg-[#fafaf9] pb-32">
      {/* Restaurant Hero Header */}
      <header
        className="safe-top text-white px-4 pt-4 pb-5 relative"
        style={{ background: `linear-gradient(145deg, #1c1917 0%, #292524 55%, ${accent} 145%)` }}
      >
        <div className="max-w-2xl mx-auto">
          <div className="flex items-center justify-between gap-2 mb-3.5">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="tap-scale inline-flex items-center gap-1 text-xs font-semibold text-white/80 hover:text-white min-h-[34px] pr-2 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> RestroBoom
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="tap-scale text-[11px] font-bold text-white/90 hover:text-white px-2.5 py-1.5 rounded-full bg-white/15 border border-white/20 cursor-pointer"
              >
                Staff Login
              </button>
              {table ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-emerald-500/25 border border-emerald-300/35 text-[11px] font-bold text-emerald-100">
                  <Utensils className="w-3 h-3" /> {table.label}
                </span>
              ) : (
                <span className="px-2.5 py-1.5 rounded-full bg-black/30 text-[11px] font-medium">View-Only</span>
              )}
            </div>
          </div>

          <h1 className="font-serif-display text-[38px] sm:text-[42px] leading-[1.02] mb-1">{restaurant.name}</h1>
          <p className="text-[13px] text-white/80 line-clamp-2">{restaurant.tagline}</p>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-white/70 mt-2.5">
            <span>{restaurant.cuisine}</span>
            <span>&bull;</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3" /> {restaurant.openingHours}
            </span>
          </div>

          {/* 1-thumb table service buttons (>=44px tap height) */}
          {canPlaceOrder && (
            <div className="grid grid-cols-3 gap-2 mt-4">
              <button
                type="button"
                onClick={() => sendServiceRequest('waiter')}
                className="tap-scale min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/14 active:bg-white/25 text-xs font-bold border border-white/20 cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" /> Waiter
              </button>
              <button
                type="button"
                onClick={() => sendServiceRequest('water')}
                className="tap-scale min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/14 active:bg-white/25 text-xs font-bold border border-white/20 cursor-pointer"
              >
                <Droplets className="w-3.5 h-3.5" /> Water
              </button>
              <button
                type="button"
                onClick={() => sendServiceRequest('bill')}
                className="tap-scale min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/14 active:bg-white/25 text-xs font-bold border border-white/20 cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" /> Bill
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Alerts & Live Tracker */}
      <div className="max-w-2xl mx-auto px-4 pt-3 space-y-3">
        {signatureWarning && (
          <div className="animate-pop-in rounded-2xl bg-amber-50 border border-amber-300 p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <div>
              <strong>Unverified QR link.</strong> Ordering is disabled to block spoofed orders. Please scan the signed sticker on your table.
            </div>
          </div>
        )}

        {!restaurant.orderingEnabled && (
          <div className="rounded-2xl bg-stone-100 border border-stone-200 p-3.5 text-xs text-stone-700">
            <strong>Digital View-Only Menu ({restaurant.plan.toUpperCase()} Plan):</strong> Browse dishes below and order with your server.
          </div>
        )}

        {serviceBanner && (
          <div className="animate-pop-in rounded-2xl bg-emerald-600 text-white px-4 py-3 text-sm font-bold flex items-center gap-2 shadow-md">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {serviceBanner}
          </div>
        )}

        {activeOrder && (
          <div className="animate-pop-in bg-white rounded-2xl border-2 p-4 shadow-sm" style={{ borderColor: accent }}>
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="text-[10px] font-extrabold uppercase tracking-widest text-stone-400">
                  Live Kitchen Status
                </div>
                <div className="font-extrabold text-sm text-stone-900">
                  {activeOrder.invoiceNumber} &bull; {activeOrder.tableLabel}
                </div>
              </div>
              <span className="text-base font-black" style={{ color: accent }}>
                {formatMoney(activeOrder.totalMinor, restaurant.currency)}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 mb-2.5">
              {ORDER_STEPS.map((st, idx) => {
                const curIdx = ORDER_STEPS.findIndex((x) => x.id === activeOrder.status);
                const done = curIdx >= idx;
                return (
                  <div key={st.id} className="text-center">
                    <div
                      className={`h-1.5 rounded-full mb-1.5 transition-colors ${done ? '' : 'bg-stone-200'}`}
                      style={done ? { backgroundColor: accent } : undefined}
                    />
                    <span className={`text-[11px] font-bold ${done ? 'text-stone-900' : 'text-stone-400'}`}>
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
      </div>

      {/* Sticky Solid Search + Filter + Category Bar (solid bg = 60fps mobile scroll!) */}
      <div className="sticky top-0 z-20 bg-[#fafaf9] border-b border-stone-200/80 mt-3">
        <div className="max-w-2xl mx-auto px-4 py-2.5 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search pasta, pizza, fries…"
                className="w-full h-11 pl-10 pr-9 rounded-xl bg-white border border-stone-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-stone-400 hover:bg-stone-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setVegOnly((v) => !v)}
              className={`tap-scale h-11 px-3.5 rounded-xl border text-xs font-extrabold whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 ${
                vegOnly
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-white text-stone-700 border-stone-200'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${vegOnly ? 'bg-white' : 'bg-emerald-600'}`} />
              Veg
            </button>
          </div>

          <div className="flex gap-2 overflow-x-auto no-scrollbar snap-x pb-0.5">
            <button
              type="button"
              onClick={() => setActiveCategory('all')}
              className={`tap-scale snap-start h-8 px-3.5 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                activeCategory === 'all' ? 'text-white shadow-xs' : 'bg-white text-stone-600 border border-stone-200'
              }`}
              style={activeCategory === 'all' ? { backgroundColor: accent } : undefined}
            >
              All ({items.filter((i) => !vegOnly || i.isVeg).length})
            </button>
            {categories.map((cat) => {
              const count = categoryCountMap.get(cat.id) || 0;
              if (vegOnly && count === 0) return null;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`tap-scale snap-start h-8 px-3.5 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                    activeCategory === cat.id ? 'text-white shadow-xs' : 'bg-white text-stone-600 border border-stone-200'
                  }`}
                  style={activeCategory === cat.id ? { backgroundColor: accent } : undefined}
                >
                  {cat.name} <span className="opacity-70 ml-0.5">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <main className="max-w-2xl mx-auto px-4 pt-4 space-y-6">
        {/* Visual Attention Spotlight: Bestsellers Horizontal Carousel */}
        {showBestsellers && (
          <section>
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-sm font-extrabold text-stone-900 inline-flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-orange-600" /> Most Loved Here
              </h2>
              <span className="text-[11px] font-medium text-stone-400">Swipe →</span>
            </div>
            <div className="flex gap-3 overflow-x-auto no-scrollbar snap-x pb-1 -mx-4 px-4">
              {bestsellers.map((it) => {
                const qty = itemQtyMap.get(it.id) || 0;
                return (
                  <div
                    key={it.id}
                    className="snap-start shrink-0 w-[184px] bg-white rounded-2xl border border-stone-200 p-3.5 flex flex-col justify-between shadow-xs"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <VegDot isVeg={it.isVeg} />
                        <span className="text-[9px] font-extrabold uppercase tracking-wider text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                          Top Pick
                        </span>
                      </div>
                      <h3 className="font-bold text-[13px] text-stone-900 leading-snug line-clamp-2 min-h-[2.3rem]">
                        {it.name}
                      </h3>
                    </div>
                    <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-stone-100">
                      <span className="font-black text-sm text-stone-950">
                        {formatMoney(it.priceMinor, restaurant.currency)}
                      </span>
                      {canPlaceOrder && (
                        <button
                          type="button"
                          onClick={() => (it.modifiers.length > 0 ? openItemSheet(it) : quickAddItem(it))}
                          className="tap-scale px-2.5 h-8 rounded-lg text-white text-xs font-extrabold cursor-pointer"
                          style={{ backgroundColor: accent }}
                        >
                          {qty > 0 ? `${qty} +` : '+ Add'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Categorized Menu List */}
        {groupedSections.length > 0 ? (
          groupedSections.map(({ category, list }) => (
            <section key={category.id} className="space-y-2.5">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base font-extrabold text-stone-900">{category.name}</h2>
                <span className="text-xs font-semibold text-stone-400">{list.length} items</span>
              </div>
              <div className="space-y-2.5">
                {list.map((it) => (
                  <MenuDishCard
                    key={it.id}
                    item={it}
                    currency={restaurant.currency}
                    accent={accent}
                    canPlaceOrder={canPlaceOrder}
                    qtyInCart={itemQtyMap.get(it.id) || 0}
                    onQuickAdd={quickAddItem}
                    onDecrement={decrementSimpleItem}
                    onOpenCustomize={openItemSheet}
                  />
                ))}
              </div>
            </section>
          ))
        ) : (
          <div className="bg-white rounded-2xl border border-dashed border-stone-300 p-10 text-center">
            <Search className="w-7 h-7 text-stone-300 mx-auto mb-2" />
            <p className="text-sm font-bold text-stone-700">No dishes match your filter</p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setVegOnly(false);
                setActiveCategory('all');
              }}
              className="mt-3 text-xs font-bold text-orange-700 hover:underline cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        )}
      </main>

      {/* Safe-Area Sticky Floating Cart Bar */}
      {canPlaceOrder && cartCount > 0 && (
        <div className="animate-pop-in fixed bottom-safe-float inset-x-4 z-30 max-w-2xl mx-auto">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="tap-scale w-full min-h-[56px] px-4 rounded-2xl text-white shadow-2xl flex items-center justify-between cursor-pointer"
            style={{ backgroundColor: accent }}
          >
            <div className="flex items-center gap-2.5 text-left">
              <span className="w-9 h-9 rounded-xl bg-black/20 flex items-center justify-center shrink-0">
                <ShoppingBag className="w-4 h-4" />
              </span>
              <div>
                <div className="text-[11px] font-semibold text-white/85 leading-none">
                  {cartCount} {cartCount === 1 ? 'item' : 'items'} added
                </div>
                <div className="text-base font-black leading-tight mt-0.5 tabular-nums">
                  {formatMoney(estTotalMinor, restaurant.currency)}
                </div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-sm font-extrabold">
              View Order <ArrowRight className="w-4 h-4" />
            </span>
          </button>
        </div>
      )}

      {/* Item Customization Bottom Sheet */}
      <Modal
        open={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        title={selectedItem?.name || ''}
        subtitle={selectedItem ? formatMoney(selectedItem.priceMinor, restaurant.currency) : ''}
      >
        {selectedItem && (
          <div className="space-y-5">
            {selectedItem.description && (
              <p className="text-sm text-stone-600 leading-relaxed">{selectedItem.description}</p>
            )}
            {selectedItem.modifiers.map((g) => (
              <div key={g.id}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-extrabold text-stone-900">{g.name}</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-stone-100 text-stone-500">
                    {g.required ? 'Required' : g.multi ? 'Add any' : 'Optional'}
                  </span>
                </div>
                <div className="space-y-2">
                  {g.options.map((opt) => {
                    const checked = (modSelections[g.id] || []).includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleMod(g.id, opt.id, g.multi)}
                        className={`tap-scale w-full min-h-[48px] px-4 py-2.5 rounded-xl border-2 text-sm flex items-center justify-between transition cursor-pointer ${
                          checked
                            ? 'border-orange-500 bg-orange-50 text-orange-950 font-bold'
                            : 'border-stone-200 hover:bg-stone-50 font-medium text-stone-800'
                        }`}
                      >
                        <span>{opt.name}</span>
                        <span className="text-xs font-bold text-stone-500 tabular-nums">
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
                placeholder="e.g., Less spicy, no onion, extra lime"
                className="w-full h-11 px-3.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>
            <button
              type="button"
              onClick={addSelectedToCart}
              className="tap-scale w-full min-h-[50px] rounded-2xl text-white font-extrabold text-sm shadow-md cursor-pointer"
              style={{ backgroundColor: accent }}
            >
              Add to Order &bull; {formatMoney(selectedItem.priceMinor + selectedModExtraMinor, restaurant.currency)}
            </button>
          </div>
        )}
      </Modal>

      {/* Cart Checkout Bottom Sheet */}
      <Modal
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title={`Your Order — ${table?.label || ''}`}
        subtitle="Totals are verified securely on the server when placed."
      >
        <div className="space-y-4">
          {orderError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-semibold">
              {orderError}
            </div>
          )}
          <div className="divide-y divide-stone-100">
            {cart.map((c) => (
              <div key={c.key} className="py-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-stone-900">{c.item.name}</div>
                  {c.modifierLabels.length > 0 && (
                    <div className="text-xs text-stone-500">{c.modifierLabels.join(', ')}</div>
                  )}
                  {c.notes && <div className="text-[11px] italic text-stone-400">“{c.notes}”</div>}
                  <div className="text-xs font-extrabold text-stone-800 mt-1 tabular-nums">
                    {formatMoney((c.item.priceMinor + c.modifierExtraMinor) * c.quantity, restaurant.currency)}
                  </div>
                </div>
                <div className="inline-flex items-center gap-1 border border-stone-200 rounded-xl p-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => updateCartQty(c.key, -1)}
                    className="tap-scale w-8 h-8 flex items-center justify-center hover:bg-stone-100 rounded-lg cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-sm font-extrabold w-5 text-center tabular-nums">{c.quantity}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => updateCartQty(c.key, 1)}
                    className="tap-scale w-8 h-8 flex items-center justify-center hover:bg-stone-100 rounded-lg cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2.5 pt-1">
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Your name (optional, for the ticket)"
              className="w-full h-11 px-3.5 rounded-xl border border-stone-200 text-sm"
            />
            <input
              type="text"
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Order note (e.g., serve starters together)"
              className="w-full h-11 px-3.5 rounded-xl border border-stone-200 text-sm"
            />
            {restaurant.promosEnabled && (
              <div className="relative">
                <Tag className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="Promo code (try ROYAL15)"
                  className="w-full h-11 pl-10 pr-3 rounded-xl border border-stone-200 text-sm uppercase"
                />
              </div>
            )}
          </div>

          <div className="bg-stone-50 rounded-2xl p-4 space-y-1.5 text-sm">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatMoney(cartSubtotalMinor, restaurant.currency)}</span>
            </div>
            {estScMinor > 0 && (
              <div className="flex justify-between text-stone-600">
                <span>Service charge ({restaurant.serviceChargeBps / 100}%)</span>
                <span className="tabular-nums">{formatMoney(estScMinor, restaurant.currency)}</span>
              </div>
            )}
            <div className="flex justify-between text-stone-600">
              <span>Tax / GST ({restaurant.taxRateBps / 100}%)</span>
              <span className="tabular-nums">{formatMoney(estTaxMinor, restaurant.currency)}</span>
            </div>
            <div className="flex justify-between font-black text-base text-stone-950 pt-2 border-t border-stone-200">
              <span>Total (Pay at table / counter)</span>
              <span className="tabular-nums">{formatMoney(estTotalMinor, restaurant.currency)}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting || cart.length === 0}
            onClick={handlePlaceOrder}
            className="tap-scale w-full min-h-[52px] rounded-2xl text-white font-extrabold text-sm shadow-lg disabled:opacity-50 cursor-pointer"
            style={{ backgroundColor: accent }}
          >
            {submitting
              ? 'Sending to Kitchen…'
              : `Place Order • ${formatMoney(estTotalMinor, restaurant.currency)}`}
          </button>
        </div>
      </Modal>
    </div>
  );
}
