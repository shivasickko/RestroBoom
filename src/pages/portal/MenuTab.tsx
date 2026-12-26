import { useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { api, ApiError } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import type { AuthState, MenuCategory, MenuItem } from '../../types';

export function MenuTab({
  auth,
  categories,
  items,
  onRefresh,
}: {
  auth: AuthState;
  categories: MenuCategory[];
  items: MenuItem[];
  onRefresh: () => void;
}) {
  const rest = auth.restaurant!;
  const isKitchen = auth.activeStaff.role === 'kitchen';
  const canEdit = ['owner', 'manager'].includes(auth.activeStaff.role) || Boolean(auth.impersonatedBy);

  const [catName, setCatName] = useState('');
  const [itemModal, setItemModal] = useState(false);
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || '');
  const [priceMajor, setPriceMajor] = useState('');
  const [desc, setDesc] = useState('');
  const [isVeg, setIsVeg] = useState(true);
  const [isBest, setIsBest] = useState(false);
  const [error, setError] = useState('');

  const addCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setError('');
    try {
      await api('/api/portal/categories', { method: 'POST', body: JSON.stringify({ name: catName.trim() }) });
      setCatName('');
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create category.');
    }
  };

  const addItem = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api('/api/portal/items', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: categoryId || categories[0]?.id,
          name,
          description: desc,
          priceMinor: Math.round(Number(priceMajor) * 100),
          isVeg,
          isBestseller: isBest,
        }),
      });
      setItemModal(false);
      setName('');
      setDesc('');
      setPriceMajor('');
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create item.');
    }
  };

  const toggleAvailable = async (item: MenuItem) => {
    setError('');
    try {
      await api(`/api/portal/items/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ available: !item.available }),
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update availability.');
    }
  };

  const deleteItem = async (item: MenuItem) => {
    if (!window.confirm(`Delete "${item.name}"?`)) return;
    await api(`/api/portal/items/${item.id}`, { method: 'DELETE' });
    onRefresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-950">Menu Builder</h1>
          <p className="text-xs text-stone-500">
            Updates reflect instantaneously on every table QR &amp; POS terminal. {isKitchen && 'Kitchen role: toggle sold-out only.'}
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => { setCategoryId(categories[0]?.id || ''); setItemModal(true); }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-orange-600 text-white text-xs font-bold hover:bg-orange-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Dish
          </button>
        )}
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">{error}</div>}

      {canEdit && (
        <form onSubmit={addCategory} className="flex gap-2 max-w-md">
          <input
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder="New category name (e.g., Wood-Fired Pizzas)"
            className="flex-1 px-3.5 py-2 rounded-xl bg-white border border-stone-200 text-sm"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold cursor-pointer">
            + Category
          </button>
        </form>
      )}

      <div className="space-y-5">
        {categories.map((cat) => {
          const catItems = items.filter((i) => i.categoryId === cat.id);
          return (
            <div key={cat.id} className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
              <div className="px-5 py-3 bg-stone-50 border-b border-stone-200 flex items-center justify-between">
                <h2 className="font-bold text-sm text-stone-900">{cat.name}</h2>
                <span className="text-xs text-stone-500">{catItems.length} items</span>
              </div>
              <div className="divide-y divide-stone-100">
                {catItems.map((it) => (
                  <div key={it.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${it.isVeg ? 'bg-emerald-500' : 'bg-red-500'}`} />
                        <span className={`font-bold text-sm ${it.available ? 'text-stone-900' : 'text-stone-400 line-through'}`}>
                          {it.name}
                        </span>
                        {it.isBestseller && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">BEST</span>}
                      </div>
                      <p className="text-xs text-stone-500 truncate mt-0.5">{it.description}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-extrabold text-sm text-stone-900">{formatMoney(it.priceMinor, rest.currency)}</span>
                      <button
                        type="button"
                        onClick={() => toggleAvailable(it)}
                        className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                          it.available ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {it.available ? 'In Stock' : 'Sold Out'}
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => deleteItem(it)}
                          className="p-1.5 rounded-lg text-stone-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {catItems.length === 0 && (
                  <p className="px-5 py-6 text-xs text-stone-400 text-center">No dishes in this category yet.</p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Modal open={itemModal} onClose={() => setItemModal(false)} title="Add Menu Dish">
        <form onSubmit={addItem} className="space-y-3.5">
          <div>
            <label className="text-xs font-bold text-stone-700 block mb-1">Category</label>
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm bg-white">
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="text-xs font-bold text-stone-700 block mb-1">Dish Name</label>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Truffle Mushroom Pasta" className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm" />
            </div>
            <div>
              <label className="text-xs font-bold text-stone-700 block mb-1">Price ({rest.currency})</label>
              <input required type="number" step="0.01" min="0" value={priceMajor} onChange={(e) => setPriceMajor(e.target.value)} placeholder="349" className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm" />
            </div>
          </div>
          <div>
            <label className="text-xs font-bold text-stone-700 block mb-1">Description</label>
            <textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Short tempting description..." className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm" />
          </div>
          <div className="flex items-center gap-5 text-xs font-semibold">
            <label className="inline-flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={isVeg} onChange={(e) => setIsVeg(e.target.checked)} className="accent-emerald-600" /> Vegetarian</label>
            <label className="inline-flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={isBest} onChange={(e) => setIsBest(e.target.checked)} className="accent-amber-600" /> Highlight as Bestseller</label>
          </div>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-orange-600 text-white font-bold text-sm cursor-pointer">Save Dish</button>
        </form>
      </Modal>
    </div>
  );
}
