import { writeAuditLog } from './audit.js';
import { generateId, hashSecret } from './crypto.js';
import { getDb } from './db.js';
import { env } from './env.js';
import { nextInvoiceNumber } from './invoices.js';
import type { ModifierGroup } from './pricing.js';

function seededRand(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Idempotently seeds Tayi Cafe (Yelahanka, Bengaluru) with its full menu,
 * pre-GST 5% prices (exact round rupee totals with 5% GST), staff PIN accounts,
 * 10 signed tables, 30 days of historical orders, and live KDS tickets.
 */
export function ensureTayiCafeDemo() {
  if (!env.enableDemoSeed) return;
  const db = getDb();

  const existing = db.prepare(`SELECT id FROM restaurants WHERE slug = 'tayi-cafe'`).get();
  if (existing) return;

  console.log('☕ Seeding Tayi Cafe (Yelahanka, Bengaluru) demo...');

  const tayiId = 'rst_tayi_cafe';

  db.prepare(`
    INSERT INTO restaurants (
      id, slug, name, tagline, cuisine, address, phone, gst_number, accent_color, currency,
      tax_rate_bps, service_charge_bps, plan, pos_analytics_addon, billing_cycle, status, max_tables, opening_hours
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    tayiId,
    'tayi-cafe',
    'Tayi Cafe',
    'Cozy neighborhood cafe in Yelahanka serving handcrafted pastas, stone-baked pizzas, toasts & soups',
    'Cafe · Continental · Italian',
    'Yelahanka New Town, Bengaluru, Karnataka',
    '+91 80 4000 7788',
    '29AABCT8842K1Z3',
    '#9a3412',
    'INR',
    500, // Exact 5% GST turns ₹152.38 → ₹160, ₹233.33 → ₹245, ₹309.52 → ₹325!
    0,
    'pro',
    0,
    'annual',
    'active',
    50,
    '10:00 AM – 11:00 PM'
  );

  // Staff & Owner accounts (Password: TayiCafe@2026!)
  const tayiPw = hashSecret('TayiCafe@2026!');
  const insertUser = db.prepare(`
    INSERT INTO users (id, restaurant_id, email, name, role, password_hash, pin_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertUser.run('usr_tayi_owner', tayiId, 'owner@tayicafe.demo', 'Tayi Cafe Owner', 'owner', tayiPw, hashSecret('1111'));
  insertUser.run('usr_tayi_mgr', tayiId, 'manager@tayicafe.demo', 'Floor Manager', 'manager', tayiPw, hashSecret('2222'));
  insertUser.run('usr_tayi_cash', tayiId, 'cashier@tayicafe.demo', 'Billing Counter', 'cashier', tayiPw, hashSecret('3333'));
  insertUser.run('usr_tayi_kit', tayiId, 'kitchen@tayicafe.demo', 'Kitchen Chef', 'kitchen', tayiPw, hashSecret('4444'));

  // 10 Signed Tables (T1 - T10)
  const tables: Array<{ id: string; code: string; label: string }> = [];
  for (let i = 1; i <= 10; i++) {
    const id = `tbl_tayi_${i}`;
    const code = `T${i}`;
    const label = `Table ${i}`;
    db.prepare(`
      INSERT INTO restaurant_tables (id, restaurant_id, label, code, capacity, scan_count)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, tayiId, label, code, i <= 4 ? 2 : i <= 8 ? 4 : 6, 40 + i * 13);
    tables.push({ id, code, label });
  }

  // Categories
  const cats = [
    { id: 'cat_tayi_soups', name: 'Soups', sort: 1 },
    { id: 'cat_tayi_burgers', name: 'Burgers, Sandwiches & Garlic Bread', sort: 2 },
    { id: 'cat_tayi_toasts', name: 'Gourmet Toasts', sort: 3 },
    { id: 'cat_tayi_starters', name: 'Starters & Bites', sort: 4 },
    { id: 'cat_tayi_pizzas', name: 'Handcrafted Pizzas', sort: 5 },
    { id: 'cat_tayi_pastas', name: 'Signature Pastas', sort: 6 },
    { id: 'cat_tayi_drinks', name: 'Fresh Coolers & Drinks', sort: 7 },
  ];
  for (const c of cats) {
    db.prepare(`INSERT INTO menu_categories (id, restaurant_id, name, sort_order) VALUES (?, ?, ?, ?)`).run(
      c.id, tayiId, c.name, c.sort
    );
  }

  // Reusable modifiers
  const pizzaMod: ModifierGroup[] = [
    {
      id: 'pizza_crust', name: 'Crust & Extras', multi: true,
      options: [
        { id: 'extra_cheese', name: 'Extra Mozzarella', priceMinor: 4500 },
        { id: 'jalapenos', name: 'Pickled Jalapeños', priceMinor: 2500 },
        { id: 'olives', name: 'Black Olives', priceMinor: 3000 },
      ],
    },
  ];
  const pastaMod: ModifierGroup[] = [
    {
      id: 'pasta_shape', name: 'Pasta Type', required: true,
      options: [
        { id: 'penne', name: 'Penne', priceMinor: 0 },
        { id: 'spaghetti', name: 'Spaghetti', priceMinor: 0 },
        { id: 'fettuccine', name: 'Fettuccine', priceMinor: 0 },
      ],
    },
    {
      id: 'pasta_extras', name: 'Add-ons', multi: true,
      options: [
        { id: 'garlic_bread', name: 'Side Garlic Bread (2 pcs)', priceMinor: 4900 },
        { id: 'parmesan', name: 'Extra Parmesan Cheese', priceMinor: 4000 },
      ],
    },
  ];
  const spiceMod: ModifierGroup[] = [
    {
      id: 'spice', name: 'Spice Level', required: true,
      options: [
        { id: 'mild', name: 'Mild', priceMinor: 0 },
        { id: 'med', name: 'Medium', priceMinor: 0 },
        { id: 'spicy', name: 'Spicy', priceMinor: 0 },
      ],
    },
  ];

  // Full Tayi Cafe Menu (exact pre-GST prices in paise)
  const items: Array<{
    id: string; cat: string; name: string; desc: string; price: number; veg: number; best: number; prep: number; mod: ModifierGroup[]; alg?: string;
  }> = [
    // Soups
    { id: 'itm_tayi_s1', cat: 'cat_tayi_soups', name: 'Chilli Corn Soup', desc: 'Sweet corn broth infused with roasted green chillies.', price: 15238, veg: 1, best: 0, prep: 8, mod: [] },
    { id: 'itm_tayi_s2', cat: 'cat_tayi_soups', name: 'Clear Soup', desc: 'Light aromatic vegetable clear broth with fresh herbs.', price: 15238, veg: 1, best: 0, prep: 7, mod: [] },
    { id: 'itm_tayi_s3', cat: 'cat_tayi_soups', name: 'Cream Of Mushroom', desc: 'Velvety roasted mushroom cream soup with cracked pepper.', price: 15238, veg: 1, best: 1, prep: 10, mod: [], alg: 'Dairy' },
    { id: 'itm_tayi_s4', cat: 'cat_tayi_soups', name: 'Hot & Sour Soup', desc: 'Classic spicy & tangy broth loaded with crunchy veggies.', price: 15238, veg: 1, best: 0, prep: 8, mod: spiceMod },
    { id: 'itm_tayi_s5', cat: 'cat_tayi_soups', name: 'Lemon Coriander Soup', desc: 'Refreshing citrus broth with garden-fresh coriander.', price: 15238, veg: 1, best: 0, prep: 8, mod: [] },
    { id: 'itm_tayi_s6', cat: 'cat_tayi_soups', name: 'Manchow Soup', desc: 'Rich garlic-soy broth topped with crispy fried noodles.', price: 15238, veg: 1, best: 1, prep: 9, mod: spiceMod, alg: 'Soy, Gluten' },

    // Burgers, Sandwiches & Garlic Bread
    { id: 'itm_tayi_b1', cat: 'cat_tayi_burgers', name: 'Signature Burger', desc: 'Loaded toasted brioche burger with house sauce & crisp lettuce.', price: 23333, veg: 1, best: 1, prep: 12, mod: spiceMod, alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_b2', cat: 'cat_tayi_burgers', name: 'Cheese Chilli Garlic Bread', desc: 'Oven-toasted baguette topped with melted mozzarella & chilli.', price: 17619, veg: 1, best: 1, prep: 8, mod: [], alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_b3', cat: 'cat_tayi_burgers', name: 'Chicken Mince Garlic Bread', desc: 'Savory spiced chicken mince baked over garlicky crust.', price: 21429, veg: 0, best: 0, prep: 10, mod: [], alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_b4', cat: 'cat_tayi_burgers', name: 'Corn & Cheese Sandwich', desc: 'Creamy sweet corn & melted cheese grilled golden.', price: 23333, veg: 1, best: 0, prep: 9, mod: [], alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_b5', cat: 'cat_tayi_burgers', name: 'Grilled Sandwich', desc: 'Classic cafe grilled club sandwich with herb chutney.', price: 23333, veg: 1, best: 0, prep: 9, mod: [], alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_b6', cat: 'cat_tayi_burgers', name: 'Pesto Paneer Sandwich', desc: 'Basil pesto tossed paneer grilled inside crusty sourdough.', price: 25714, veg: 1, best: 1, prep: 11, mod: [], alg: 'Gluten, Dairy, Nuts' },

    // Gourmet Toasts
    { id: 'itm_tayi_t1', cat: 'cat_tayi_toasts', name: 'Peri Peri Chicken Toast', desc: 'Fiery peri peri chicken over crunchy buttered cafe toast.', price: 25714, veg: 0, best: 1, prep: 11, mod: spiceMod, alg: 'Gluten' },
    { id: 'itm_tayi_t2', cat: 'cat_tayi_toasts', name: 'Peri Peri Paneer Toast', desc: 'Zesty peri peri spiced paneer grilled on toasted loaf.', price: 23333, veg: 1, best: 0, prep: 10, mod: spiceMod, alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_t3', cat: 'cat_tayi_toasts', name: 'Pesto Chicken Toast', desc: 'Herb-roasted chicken with fresh basil pesto on warm toast.', price: 25714, veg: 0, best: 0, prep: 11, mod: [], alg: 'Gluten, Nuts' },
    { id: 'itm_tayi_t4', cat: 'cat_tayi_toasts', name: 'Pesto Paneer Toast', desc: 'Creamy paneer ribbons glazed with house green pesto.', price: 23333, veg: 1, best: 0, prep: 10, mod: [], alg: 'Gluten, Dairy, Nuts' },
    { id: 'itm_tayi_t5', cat: 'cat_tayi_toasts', name: 'Sun Dried Tomato Toast', desc: 'Tangy sun-dried tomatoes, garlic herb spread & fresh basil (est. price).', price: 23333, veg: 1, best: 0, prep: 9, mod: [], alg: 'Gluten, Dairy' },

    // Starters & Bites
    { id: 'itm_tayi_st1', cat: 'cat_tayi_starters', name: 'American Crispy Corn', desc: 'Golden crispy sweet corn tossed with scallions & black pepper.', price: 21429, veg: 1, best: 1, prep: 10, mod: spiceMod },
    { id: 'itm_tayi_st2', cat: 'cat_tayi_starters', name: 'Broccoli Lollipop', desc: 'Crunchy spiced broccoli bites served with tangy house dip.', price: 24762, veg: 1, best: 0, prep: 12, mod: [] },
    { id: 'itm_tayi_st3', cat: 'cat_tayi_starters', name: 'Crispy Chicken Bites', desc: 'Golden fried tender chicken bites with signature seasoning.', price: 27143, veg: 0, best: 0, prep: 12, mod: spiceMod },
    { id: 'itm_tayi_st4', cat: 'cat_tayi_starters', name: 'Chicken Spring Roll', desc: 'Crisp hand-rolled pastry filled with savory chicken & greens.', price: 23810, veg: 0, best: 0, prep: 11, mod: [], alg: 'Gluten, Soy' },
    { id: 'itm_tayi_st5', cat: 'cat_tayi_starters', name: 'Chicken Wings', desc: 'Crispy glazed wings tossed in bold spicy-sweet cafe sauce.', price: 27143, veg: 0, best: 1, prep: 14, mod: spiceMod },
    { id: 'itm_tayi_st6', cat: 'cat_tayi_starters', name: 'French Fries', desc: 'Classic golden salted shoestring fries.', price: 11905, veg: 1, best: 1, prep: 7, mod: [] },
    { id: 'itm_tayi_st7', cat: 'cat_tayi_starters', name: 'Golden Fried Prawns', desc: 'Crisp battered prawns served with zesty tartar dip.', price: 27143, veg: 0, best: 1, prep: 14, mod: [], alg: 'Shellfish' },
    { id: 'itm_tayi_st8', cat: 'cat_tayi_starters', name: 'Lemon Chicken', desc: 'Tender wok-tossed chicken finished with bright lemon glaze.', price: 27143, veg: 0, best: 0, prep: 13, mod: [] },
    { id: 'itm_tayi_st9', cat: 'cat_tayi_starters', name: 'Veg Manchurian', desc: 'Crispy vegetable dumplings tossed in savory garlic-soy sauce.', price: 23333, veg: 1, best: 0, prep: 12, mod: spiceMod, alg: 'Soy, Gluten' },
    { id: 'itm_tayi_st10', cat: 'cat_tayi_starters', name: 'Mexican Cheese Balls', desc: 'Spiced golden-fried jalapeno & melted cheese poppers.', price: 23333, veg: 1, best: 1, prep: 11, mod: [], alg: 'Dairy, Gluten' },
    { id: 'itm_tayi_st11', cat: 'cat_tayi_starters', name: 'Veg Spring Roll', desc: 'Golden crispy rolls packed with julienned veggies.', price: 21429, veg: 1, best: 0, prep: 10, mod: [], alg: 'Gluten, Soy' },
    { id: 'itm_tayi_st12', cat: 'cat_tayi_starters', name: 'Voodoo Fries', desc: 'Loaded spiced fries drizzled with smoky cheese sauce (est. price).', price: 17619, veg: 1, best: 1, prep: 9, mod: spiceMod, alg: 'Dairy' },

    // Pizzas
    { id: 'itm_tayi_pz1', cat: 'cat_tayi_pizzas', name: 'BBQ Chicken Pizza', desc: 'Smoky barbecue chicken, caramelized onions & melted mozzarella.', price: 35714, veg: 0, best: 1, prep: 16, mod: pizzaMod, alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_pz2', cat: 'cat_tayi_pizzas', name: 'Cajun Paneer Pizza', desc: 'Cajun-spiced paneer cubes, peppers & stretchy mozzarella.', price: 28095, veg: 1, best: 0, prep: 15, mod: pizzaMod, alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_pz3', cat: 'cat_tayi_pizzas', name: 'Chicken Pepperoni Pizza', desc: 'Classic savory chicken pepperoni slices over rich tomato sauce.', price: 34286, veg: 0, best: 1, prep: 15, mod: pizzaMod, alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_pz4', cat: 'cat_tayi_pizzas', name: 'Chimichurri Prawns Pizza', desc: 'Herbaceous chimichurri prawns baked on artisan thin crust.', price: 36667, veg: 0, best: 1, prep: 17, mod: pizzaMod, alg: 'Shellfish, Gluten, Dairy' },
    { id: 'itm_tayi_pz5', cat: 'cat_tayi_pizzas', name: 'Four Seasons Pizza', desc: 'Quartered gourmet toppings representing four vibrant flavors.', price: 36667, veg: 1, best: 0, prep: 16, mod: pizzaMod, alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_pz6', cat: 'cat_tayi_pizzas', name: 'Garden Fresh Pizza', desc: 'Crisp bell peppers, olives, onions, corn & basil.', price: 27143, veg: 1, best: 0, prep: 14, mod: pizzaMod, alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_pz7', cat: 'cat_tayi_pizzas', name: 'Lemon Butter Prawns Pizza', desc: 'Succulent prawns in fragrant lemon-garlic butter glaze.', price: 36667, veg: 0, best: 0, prep: 17, mod: pizzaMod, alg: 'Shellfish, Gluten, Dairy' },
    { id: 'itm_tayi_pz8', cat: 'cat_tayi_pizzas', name: 'Margherita [Medium]', desc: 'Fresh mozzarella, ripe tomato sauce & sweet Italian basil.', price: 23810, veg: 1, best: 1, prep: 13, mod: pizzaMod, alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_pz9', cat: 'cat_tayi_pizzas', name: 'Paneer Tikka Pizza', desc: 'Charred tandoori paneer tikka, red onions & mozzarella.', price: 29524, veg: 1, best: 1, prep: 15, mod: pizzaMod, alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_pz10', cat: 'cat_tayi_pizzas', name: 'Peri Peri Chicken Pizza', desc: 'Bold peri peri chicken with roasted peppers & gooey cheese.', price: 34286, veg: 0, best: 0, prep: 16, mod: pizzaMod, alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_pz11', cat: 'cat_tayi_pizzas', name: 'Pesto Chicken Pizza', desc: 'Grilled chicken drizzled over aromatic basil pesto base.', price: 35714, veg: 0, best: 0, prep: 16, mod: pizzaMod, alg: 'Gluten, Dairy, Nuts' },
    { id: 'itm_tayi_pz12', cat: 'cat_tayi_pizzas', name: 'Pesto Veg Pizza', desc: 'Fresh basil pesto, cherry tomatoes, olives & mozzarella.', price: 29524, veg: 1, best: 0, prep: 15, mod: pizzaMod, alg: 'Gluten, Dairy, Nuts' },

    // Pastas (includes PDF highlight dishes!)
    { id: 'itm_tayi_pa1', cat: 'cat_tayi_pastas', name: 'Aglio E Olio', desc: 'Classic olive oil, roasted garlic, chilli flakes & parsley.', price: 30952, veg: 1, best: 0, prep: 14, mod: pastaMod, alg: 'Gluten' },
    { id: 'itm_tayi_pa2', cat: 'cat_tayi_pastas', name: 'Alfredo (White Sauce Fettuccine)', desc: 'Creamy parmesan white sauce tossed with fettuccine & olives.', price: 30952, veg: 1, best: 1, prep: 15, mod: pastaMod, alg: 'Gluten, Dairy' },
    { id: 'itm_tayi_pa3', cat: 'cat_tayi_pastas', name: "All'arrabbiata", desc: 'Fiery roasted tomato & garlic sauce with fresh Italian herbs.', price: 30952, veg: 1, best: 0, prep: 14, mod: pastaMod, alg: 'Gluten' },
    { id: 'itm_tayi_pa4', cat: 'cat_tayi_pastas', name: 'Pesto Pasta', desc: 'Silky basil pesto, toasted nuts & shaved parmesan.', price: 30952, veg: 1, best: 0, prep: 14, mod: pastaMod, alg: 'Gluten, Dairy, Nuts' },
    { id: 'itm_tayi_pa5', cat: 'cat_tayi_pastas', name: 'Rose (Pink Sauce Spaghetti)', desc: 'Customer favorite creamy tomato-rosa spaghetti pasta.', price: 30952, veg: 1, best: 1, prep: 15, mod: pastaMod, alg: 'Gluten, Dairy' },

    // Drinks (from Google Maps highlights in PDF)
    { id: 'itm_tayi_dr1', cat: 'cat_tayi_drinks', name: 'Fresh Lime Juice', desc: 'Chilled freshly squeezed sweet & salt lime cooler (est. price).', price: 11905, veg: 1, best: 1, prep: 4, mod: [] },
  ];

  const insertItem = db.prepare(`
    INSERT INTO menu_items (id, restaurant_id, category_id, name, description, price_minor, is_veg, is_bestseller, allergens, prep_minutes, modifiers_json, available, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  items.forEach((it, idx) => {
    insertItem.run(it.id, tayiId, it.cat, it.name, it.desc, it.price, it.veg, it.best, it.alg || '', it.prep, JSON.stringify(it.mod), idx);
  });

  // 30 Days of realistic order history for Tayi Cafe analytics
  const rand = seededRand(887766);
  const insertOrder = db.prepare(`
    INSERT INTO orders (
      id, restaurant_id, invoice_number, idempotency_key, table_id, table_label,
      channel, status, payment_status, payment_method,
      subtotal_minor, discount_minor, discount_reason, tax_minor, service_charge_minor, total_minor,
      customer_name, notes, created_at, preparing_at, ready_at, served_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 0, ?, '', '', ?, ?, ?, ?)
  `);
  const insertOrderItem = db.prepare(`
    INSERT INTO order_items (id, restaurant_id, order_id, menu_item_id, name, unit_price_minor, modifier_price_minor, quantity, modifiers_json, line_total_minor, notes)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, '[]', ?, '')
  `);

  const byId = new Map(items.map((x) => [x.id, x]));
  const popularPool = [
    byId.get('itm_tayi_pa2'), // Alfredo
    byId.get('itm_tayi_pa5'), // Rose Pink Sauce
    byId.get('itm_tayi_pz8'), // Margherita
    byId.get('itm_tayi_pz1'), // BBQ Chicken Pizza
    byId.get('itm_tayi_st6'), // French Fries
    byId.get('itm_tayi_b2'),  // Cheese Chilli Garlic Bread
    byId.get('itm_tayi_t1'),  // Peri Peri Chicken Toast
    byId.get('itm_tayi_dr1'), // Fresh Lime Juice
    byId.get('itm_tayi_st1'), // American Crispy Corn
    byId.get('itm_tayi_s3'),  // Cream of Mushroom
    byId.get('itm_tayi_pz9'), // Paneer Tikka Pizza
    byId.get('itm_tayi_st5'), // Chicken Wings
  ].filter((x): x is NonNullable<typeof x> => Boolean(x));

  const channels = ['qr', 'qr', 'qr', 'pos', 'pos', 'takeaway'] as const;
  const payMethods = ['upi', 'upi', 'upi', 'card', 'cash'] as const;

  for (let dayOffset = 29; dayOffset >= 0; dayOffset--) {
    const date = new Date(Date.now() - dayOffset * 86_400_000);
    const isWeekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
    const count = Math.round((isWeekend ? 16 : 11) * (0.75 + rand() * 0.55));
    for (let j = 0; j < count; j++) {
      const hour = rand() > 0.4 ? 17 + Math.floor(rand() * 5) : 12 + Math.floor(rand() * 3);
      const min = Math.floor(rand() * 60);
      const orderDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour, min, 0));
      if (orderDate.getTime() > Date.now()) continue;

      const createdAt = orderDate.toISOString().replace('T', ' ').slice(0, 19);
      const prepMins = 9 + Math.floor(rand() * 12);
      const prepAt = new Date(orderDate.getTime() + 2 * 60_000).toISOString().replace('T', ' ').slice(0, 19);
      const readyAt = new Date(orderDate.getTime() + prepMins * 60_000).toISOString().replace('T', ' ').slice(0, 19);
      const servedAt = new Date(orderDate.getTime() + (prepMins + 3) * 60_000).toISOString().replace('T', ' ').slice(0, 19);

      const tbl = tables[Math.floor(rand() * tables.length)];
      const channel = channels[Math.floor(rand() * channels.length)];
      const lineCount = 1 + Math.floor(rand() * 3);
      let subtotal = 0;
      const lines: Array<{ id: string; name: string; price: number; qty: number; total: number }> = [];
      for (let k = 0; k < lineCount; k++) {
        const it = rand() > 0.35 ? popularPool[Math.floor(rand() * popularPool.length)] : items[Math.floor(rand() * items.length)];
        const qty = rand() > 0.78 ? 2 : 1;
        const total = it.price * qty;
        subtotal += total;
        lines.push({ id: it.id, name: it.name, price: it.price, qty, total });
      }
      const discount = rand() > 0.9 ? Math.round(subtotal * 0.1) : 0;
      const taxable = subtotal - discount;
      const tax = Math.round((taxable * 500) / 10_000);
      const isVoid = rand() > 0.98;
      const oid = generateId('ord');
      const inv = nextInvoiceNumber(tayiId, 'tayi-cafe', orderDate);

      insertOrder.run(
        oid, tayiId, inv, `tayi_seed_${oid}`,
        channel === 'takeaway' ? null : tbl.id,
        channel === 'takeaway' ? 'Takeaway' : tbl.label,
        channel,
        isVoid ? 'voided' : 'served',
        isVoid ? 'refunded' : 'paid',
        payMethods[Math.floor(rand() * payMethods.length)],
        subtotal, discount, tax, taxable + tax,
        createdAt, prepAt, readyAt, servedAt
      );
      for (const l of lines) {
        insertOrderItem.run(generateId('oit'), tayiId, oid, l.id, l.name, l.price, l.qty, l.total);
      }
    }
  }

  // Live active KDS tickets so Kitchen Display looks instantly active during the pitch!
  const pick = (ids: string[]) => ids.map((id) => byId.get(id)!).filter(Boolean);
  const liveTickets = [
    { tbl: tables[0], channel: 'qr', status: 'received', pick: pick(['itm_tayi_pa5', 'itm_tayi_b2', 'itm_tayi_dr1']) },
    { tbl: tables[3], channel: 'qr', status: 'preparing', pick: pick(['itm_tayi_pa2', 'itm_tayi_pz1', 'itm_tayi_st6']) },
    { tbl: tables[6], channel: 'pos', status: 'ready', pick: pick(['itm_tayi_pz8', 'itm_tayi_st1']) },
  ];
  for (const t of liveTickets) {
    const oid = generateId('ord');
    const sub = t.pick.reduce((s, x) => s + x.price, 0);
    const tax = Math.round((sub * 500) / 10_000);
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    db.prepare(`
      INSERT INTO orders (
        id, restaurant_id, invoice_number, idempotency_key, table_id, table_label,
        channel, status, payment_status, payment_method,
        subtotal_minor, discount_minor, tax_minor, service_charge_minor, total_minor, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', 'pending', ?, 0, ?, 0, ?, ?)
    `).run(oid, tayiId, nextInvoiceNumber(tayiId, 'tayi-cafe'), `tayi_live_${oid}`, t.tbl.id, t.tbl.label, t.channel, t.status, sub, tax, sub + tax, now);
    for (const it of t.pick) {
      insertOrderItem.run(generateId('oit'), tayiId, oid, it.id, it.name, it.price, 1, it.price);
    }
  }

  // One open waiter call alert
  db.prepare(`INSERT INTO service_requests (id, restaurant_id, table_id, table_label, type) VALUES (?, ?, ?, 'Table 2', 'water')`).run(
    generateId('srv'), tayiId, tables[1].id
  );

  writeAuditLog({
    restaurantId: tayiId,
    actorName: 'System Seeder',
    actorRole: 'system',
    action: 'TAYI_CAFE_DEMO_READY',
    entityType: 'restaurant',
    entityId: tayiId,
    metadata: { items: items.length, location: 'Yelahanka, Bengaluru', plan: 'pro' },
  });

  console.log('✅ Tayi Cafe demo ready!');
  console.log('   Owner:   owner@tayicafe.demo / TayiCafe@2026! (PIN: 1111)');
  console.log('   Manager: manager@tayicafe.demo / TayiCafe@2026! (PIN: 2222)');
  console.log('   Cashier: cashier@tayicafe.demo / TayiCafe@2026! (PIN: 3333)');
  console.log('   Kitchen: kitchen@tayicafe.demo / TayiCafe@2026! (PIN: 4444)');
}
