import { writeAuditLog } from './audit.js';
import { generateId, hashSecret } from './crypto.js';
import { getDb } from './db.js';
import { env } from './env.js';
import { nextInvoiceNumber } from './invoices.js';
import type { ModifierGroup } from './pricing.js';
import { ensureTayiCafeDemo } from './seedTayiCafe.js';

function seededRand(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function seedDatabaseIfEmpty() {
  if (!env.enableDemoSeed) return;
  const db = getDb();
  ensureTayiCafeDemo();
  const count = db.prepare(`SELECT COUNT(*) as cnt FROM restaurants WHERE slug != 'tayi-cafe'`).get() as { cnt: number };
  if (count.cnt > 0) return;

  console.log('🌱 Seeding RestroBoom multi-tenant demo data...');

  // 1. Platform Super-Admin
  db.prepare(`
    INSERT INTO users (id, restaurant_id, email, name, role, password_hash, pin_hash)
    VALUES (?, NULL, 'admin@restroboom.local', 'Platform Admin', 'super_admin', ?, NULL)
  `).run('usr_superadmin', hashSecret('Admin@Restro2026!'));

  // 2. Demo Restaurants
  const spiceId = 'rst_spice_garden';
  const brewId = 'rst_brew_bean';
  const royalId = 'rst_royal_tandoor';

  db.prepare(`
    INSERT INTO restaurants (
      id, slug, name, tagline, cuisine, address, phone, gst_number, accent_color, currency,
      tax_rate_bps, service_charge_bps, plan, pos_analytics_addon, billing_cycle, status, max_tables, opening_hours
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    spiceId, 'spice-garden', 'Spice Garden Kitchen',
    'Modern Indian small plates, wood-fired breads & craft coolers',
    'Modern Indian', '42 Indiranagar 100ft Rd, Bengaluru', '+91 80 4123 9988', '29AABCS1429B1Z5',
    '#c2410c', 'INR', 500, 0, 'pro', 0, 'annual', 'active', 50, '11:30 AM – 11:30 PM'
  );

  db.prepare(`
    INSERT INTO restaurants (
      id, slug, name, tagline, cuisine, address, phone, gst_number, accent_color, currency,
      tax_rate_bps, service_charge_bps, plan, pos_analytics_addon, billing_cycle, status, max_tables, opening_hours
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    brewId, 'brew-bean', 'Brew & Bean Roastery',
    'Specialty pour-overs, sourdough toasts & morning pastries',
    'Cafe & Bakery', '18 Bandra West, Mumbai', '+91 22 2640 1122', '27AADCB2234M1Z1',
    '#15803d', 'INR', 500, 0, 'starter', 1, 'monthly', 'active', 15, '7:30 AM – 10:00 PM'
  );

  db.prepare(`
    INSERT INTO restaurants (
      id, slug, name, tagline, cuisine, address, phone, gst_number, accent_color, currency,
      tax_rate_bps, service_charge_bps, plan, pos_analytics_addon, billing_cycle, status, max_tables, custom_domain, opening_hours
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    royalId, 'royal-tandoor', 'The Royal Tandoor',
    'Heritage North Indian dining & charcoal kebabs since 1998',
    'North Indian & Grill', '7 Connaught Place, New Delhi', '+91 11 4567 3344', '07AAECR5566K1Z9',
    '#b45309', 'INR', 500, 500, 'ultimate', 0, 'annual', 'active', 200, 'menu.royaltandoor.in', '12:00 PM – 12:00 AM'
  );

  // 3. Staff & Owner accounts (Password: Demo@1234!)
  const demoPw = hashSecret('Demo@1234!');
  const insertUser = db.prepare(`
    INSERT INTO users (id, restaurant_id, email, name, role, password_hash, pin_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  // Spice Garden staff
  insertUser.run('usr_sg_owner', spiceId, 'owner@spicegarden.demo', 'Aarav Mehta', 'owner', demoPw, hashSecret('1111'));
  insertUser.run('usr_sg_mgr', spiceId, 'manager@spicegarden.demo', 'Neha Kapoor', 'manager', demoPw, hashSecret('2222'));
  insertUser.run('usr_sg_cash', spiceId, 'cashier@spicegarden.demo', 'Rohan Das', 'cashier', demoPw, hashSecret('3333'));
  insertUser.run('usr_sg_kit', spiceId, 'kitchen@spicegarden.demo', 'Chef Vikram', 'kitchen', demoPw, hashSecret('4444'));
  // Brew & Bean owner
  insertUser.run('usr_bb_owner', brewId, 'owner@brewbean.demo', 'Meera Nair', 'owner', demoPw, hashSecret('1111'));
  // Royal Tandoor owner
  insertUser.run('usr_rt_owner', royalId, 'owner@royaltandoor.demo', 'Kabir Singh', 'owner', demoPw, hashSecret('1111'));

  // 4. Tables
  const spiceTables: Array<{ id: string; code: string; label: string }> = [];
  for (let i = 1; i <= 10; i++) {
    const id = `tbl_sg_${i}`;
    const code = `T${i}`;
    const label = `Table ${i}`;
    db.prepare(`INSERT INTO restaurant_tables (id, restaurant_id, label, code, capacity, scan_count) VALUES (?, ?, ?, ?, ?, ?)`).run(
      id, spiceId, label, code, i <= 4 ? 2 : i <= 8 ? 4 : 6, 35 + i * 11
    );
    spiceTables.push({ id, code, label });
  }
  const brewTables: Array<{ id: string; code: string; label: string }> = [];
  for (let i = 1; i <= 6; i++) {
    const id = `tbl_bb_${i}`;
    db.prepare(`INSERT INTO restaurant_tables (id, restaurant_id, label, code, capacity, scan_count) VALUES (?, ?, ?, ?, ?, ?)`).run(
      id, brewId, `Table ${i}`, `T${i}`, 2, 20 + i * 7
    );
    brewTables.push({ id, code: `T${i}`, label: `Table ${i}` });
  }
  const royalTables: Array<{ id: string; code: string; label: string }> = [];
  for (let i = 1; i <= 8; i++) {
    const id = `tbl_rt_${i}`;
    db.prepare(`INSERT INTO restaurant_tables (id, restaurant_id, label, code, capacity, scan_count) VALUES (?, ?, ?, ?, ?, ?)`).run(
      id, royalId, `Table ${i}`, `T${i}`, 4, 48 + i * 9
    );
    royalTables.push({ id, code: `T${i}`, label: `Table ${i}` });
  }

  // 5. Menus
  const spiceMod: ModifierGroup[] = [
    {
      id: 'spice_lvl', name: 'Spice Level', required: true,
      options: [
        { id: 'mild', name: 'Mild', priceMinor: 0 },
        { id: 'med', name: 'Medium', priceMinor: 0 },
        { id: 'hot', name: 'Fiery Hot', priceMinor: 0 },
      ],
    },
    {
      id: 'addons', name: 'Add-ons', multi: true,
      options: [
        { id: 'butter', name: 'Extra Desi Ghee', priceMinor: 4000 },
        { id: 'cheese', name: 'Truffle Cheese Drizzle', priceMinor: 7000 },
      ],
    },
  ];
  const breadMod: ModifierGroup[] = [
    {
      id: 'bread_style', name: 'Finish', multi: true,
      options: [
        { id: 'garlic', name: 'Burnt Garlic Butter', priceMinor: 3000 },
        { id: 'chili', name: 'Green Chilli & Herb', priceMinor: 2500 },
      ],
    },
  ];
  const milkMod: ModifierGroup[] = [
    {
      id: 'milk', name: 'Milk Choice', required: true,
      options: [
        { id: 'whole', name: 'Whole Milk', priceMinor: 0 },
        { id: 'oat', name: 'Oat Milk', priceMinor: 6000 },
        { id: 'almond', name: 'Almond Milk', priceMinor: 6000 },
      ],
    },
  ];

  // Spice Garden categories + items
  const sgCats = [
    { id: 'cat_sg_1', name: 'Small Plates & Starters', sort: 1 },
    { id: 'cat_sg_2', name: 'Signature Mains', sort: 2 },
    { id: 'cat_sg_3', name: 'Artisan Breads & Rice', sort: 3 },
    { id: 'cat_sg_4', name: 'Coolers & Desserts', sort: 4 },
  ];
  for (const c of sgCats) {
    db.prepare(`INSERT INTO menu_categories (id, restaurant_id, name, sort_order) VALUES (?, ?, ?, ?)`).run(c.id, spiceId, c.name, c.sort);
  }
  const sgItems = [
    { id: 'itm_sg_1', cat: 'cat_sg_1', name: 'Charred Paneer Tikka', desc: 'Smoked cottage cheese, kasundi mustard glaze, pickled shallots.', price: 34900, veg: 1, best: 1, prep: 14, mod: spiceMod, alg: 'Dairy, Mustard' },
    { id: 'itm_sg_2', cat: 'cat_sg_1', name: 'Crispy Lotus Stem', desc: 'Honey chilli toss, toasted sesame, spring onion curls.', price: 29900, veg: 1, best: 0, prep: 10, mod: [], alg: 'Sesame' },
    { id: 'itm_sg_3', cat: 'cat_sg_1', name: 'Malabar Pepper Chicken', desc: 'Tellicherry pepper roast, curry leaves, crispy coconut shards.', price: 39900, veg: 0, best: 1, prep: 15, mod: spiceMod, alg: '' },
    { id: 'itm_sg_4', cat: 'cat_sg_1', name: 'Tandoori Broccoli Florets', desc: 'Charred broccoli, almond cream marinade, saffron dust.', price: 31900, veg: 1, best: 0, prep: 12, mod: [], alg: 'Dairy, Nuts' },
    { id: 'itm_sg_5', cat: 'cat_sg_2', name: 'Old Delhi Butter Chicken', desc: 'Coal-roasted tikka simmered in silky heirloom tomato makhani.', price: 46900, veg: 0, best: 1, prep: 18, mod: spiceMod, alg: 'Dairy, Cashew' },
    { id: 'itm_sg_6', cat: 'cat_sg_2', name: '24-Hour Dal Makhani', desc: 'Slow-cooked black lentils, churned white butter, cream swirl.', price: 37900, veg: 1, best: 1, prep: 10, mod: spiceMod, alg: 'Dairy' },
    { id: 'itm_sg_7', cat: 'cat_sg_2', name: 'Smoked Palak Burrata', desc: 'Velvety spinach gravy topped with fresh artisanal burrata.', price: 42900, veg: 1, best: 0, prep: 14, mod: [], alg: 'Dairy' },
    { id: 'itm_sg_8', cat: 'cat_sg_2', name: 'Nalli Nihari Slow Braise', desc: 'Overnight spiced lamb shank, ginger juliennes, lime.', price: 62900, veg: 0, best: 1, prep: 20, mod: spiceMod, alg: '' },
    { id: 'itm_sg_9', cat: 'cat_sg_3', name: 'Truffle Butter Garlic Naan', desc: 'Blistered clay-oven naan brushed with roasted garlic & butter.', price: 11900, veg: 1, best: 1, prep: 6, mod: breadMod, alg: 'Gluten, Dairy' },
    { id: 'itm_sg_10', cat: 'cat_sg_3', name: 'Awadhi Subz Dum Biryani', desc: 'Aged basmati sealed in dough with saffron, rose water & raita.', price: 39900, veg: 1, best: 0, prep: 16, mod: spiceMod, alg: 'Dairy' },
    { id: 'itm_sg_11', cat: 'cat_sg_4', name: 'Kokum Chilli Spritz', desc: 'House kokum reduction, sparkling soda, smoked sea salt rim.', price: 18900, veg: 1, best: 1, prep: 5, mod: [], alg: '' },
    { id: 'itm_sg_12', cat: 'cat_sg_4', name: 'Saffron Rasmalai Tres Leches', desc: 'Sponge soaked in kesar cardamom milk, pistachio crumble.', price: 24900, veg: 1, best: 1, prep: 5, mod: [], alg: 'Dairy, Gluten, Nuts' },
    { id: 'itm_sg_13', cat: 'cat_sg_4', name: 'Cold Brew Masala Tonic', desc: '18-hour single estate cold brew with cardamom citrus tonic.', price: 21900, veg: 1, best: 0, prep: 4, mod: [], alg: '' },
  ];
  const insertItem = db.prepare(`
    INSERT INTO menu_items (id, restaurant_id, category_id, name, description, price_minor, is_veg, is_bestseller, allergens, prep_minutes, modifiers_json, available, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  sgItems.forEach((it, idx) => {
    insertItem.run(it.id, spiceId, it.cat, it.name, it.desc, it.price, it.veg, it.best, it.alg, it.prep, JSON.stringify(it.mod), idx);
  });

  // Brew & Bean menu (Starter + POS/Analytics add-on)
  db.prepare(`INSERT INTO menu_categories (id, restaurant_id, name, sort_order) VALUES ('cat_bb_1', ?, 'Specialty Coffee', 1)`).run(brewId);
  db.prepare(`INSERT INTO menu_categories (id, restaurant_id, name, sort_order) VALUES ('cat_bb_2', ?, 'Sourdough & Bakery', 2)`).run(brewId);
  const bbItems = [
    { id: 'itm_bb_1', cat: 'cat_bb_1', name: 'Iced Oat Cortado', desc: 'Double ristretto over silky oat milk and crystal ice.', price: 24000, veg: 1, best: 1, mod: milkMod },
    { id: 'itm_bb_2', cat: 'cat_bb_1', name: 'Chikmagalur Pour Over', desc: 'Single-origin V60 brew with notes of dark cocoa & orange peel.', price: 22000, veg: 1, best: 0, mod: [] },
    { id: 'itm_bb_3', cat: 'cat_bb_1', name: 'Sea Salt Caramel Latte', desc: 'Espresso, house caramel reduction, flaky Maldon salt.', price: 26000, veg: 1, best: 1, mod: milkMod },
    { id: 'itm_bb_4', cat: 'cat_bb_2', name: 'Avocado Chili Sourdough', desc: 'Country loaf, smashed avocado, poached egg option, chilli oil.', price: 34000, veg: 1, best: 1, mod: [] },
    { id: 'itm_bb_5', cat: 'cat_bb_2', name: 'Almond Butter Croissant', desc: '27-layer laminated pastry filled with roasted almond frangipane.', price: 21000, veg: 1, best: 1, mod: [] },
  ];
  bbItems.forEach((it, idx) => insertItem.run(it.id, brewId, it.cat, it.name, it.desc, it.price, it.veg, it.best, '', 6, JSON.stringify(it.mod), idx));

  // Royal Tandoor menu (Ultimate plan)
  db.prepare(`INSERT INTO menu_categories (id, restaurant_id, name, sort_order) VALUES ('cat_rt_1', ?, 'Charcoal Kebabs', 1)`).run(royalId);
  db.prepare(`INSERT INTO menu_categories (id, restaurant_id, name, sort_order) VALUES ('cat_rt_2', ?, 'Royal Curries', 2)`).run(royalId);
  const rtItems = [
    { id: 'itm_rt_1', cat: 'cat_rt_1', name: 'Galouti Kebab Platter', desc: 'Melt-in-mouth smoked patties on saffron ulte tawe ka paratha.', price: 54900, veg: 0, best: 1, mod: spiceMod },
    { id: 'itm_rt_2', cat: 'cat_rt_1', name: 'Subz Seekh Royale', desc: 'Char-grilled spiced root vegetable skewers with mint chutney.', price: 39900, veg: 1, best: 0, mod: spiceMod },
    { id: 'itm_rt_3', cat: 'cat_rt_2', name: 'Rogan Josh Heritage', desc: 'Kashmiri style braised lamb in aromatic ratan jot gravy.', price: 59900, veg: 0, best: 1, mod: spiceMod },
    { id: 'itm_rt_4', cat: 'cat_rt_2', name: 'Paneer Lababdar', desc: 'Simmered tomato cashew emulsion with fresh grated paneer.', price: 42900, veg: 1, best: 1, mod: spiceMod },
  ];
  rtItems.forEach((it, idx) => insertItem.run(it.id, royalId, it.cat, it.name, it.desc, it.price, it.veg, it.best, '', 16, JSON.stringify(it.mod), idx));

  // Promo code for Ultimate demo
  db.prepare(`INSERT INTO promos (id, restaurant_id, code, description, discount_bps, min_order_minor) VALUES (?, ?, 'ROYAL15', '15% off orders above ₹800', 1500, 80000)`).run(
    generateId('prm'), royalId
  );

  // 6. Seed 30 days of realistic historical orders for analytics
  const rand = seededRand(20261226);
  const insertOrder = db.prepare(`
    INSERT INTO orders (
      id, restaurant_id, invoice_number, idempotency_key, table_id, table_label,
      channel, status, payment_status, payment_method,
      subtotal_minor, discount_minor, discount_reason, tax_minor, service_charge_minor, total_minor,
      customer_name, notes, created_at, preparing_at, ready_at, served_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, '', '', ?, ?, ?, ?)
  `);
  const insertOrderItem = db.prepare(`
    INSERT INTO order_items (id, restaurant_id, order_id, menu_item_id, name, unit_price_minor, modifier_price_minor, quantity, modifiers_json, line_total_minor, notes)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, '[]', ?, '')
  `);

  function seedOrdersFor(
    restId: string,
    slug: string,
    tables: Array<{ id: string; label: string }>,
    items: Array<{ id: string; name: string; price: number }>,
    channels: Array<'qr' | 'pos' | 'takeaway'>,
    ordersPerDayBase: number,
    scBps: number
  ) {
    const payMethods = ['upi', 'upi', 'card', 'cash', 'upi', 'card'] as const;
    for (let dayOffset = 29; dayOffset >= 0; dayOffset--) {
      const date = new Date(Date.now() - dayOffset * 86_400_000);
      const isWeekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
      const count = Math.max(2, Math.round(ordersPerDayBase * (isWeekend ? 1.45 : 1) * (0.7 + rand() * 0.6)));
      for (let j = 0; j < count; j++) {
        // Peak lunch (12-14) and dinner (19-22)
        const isDinner = rand() > 0.38;
        const hour = isDinner ? 18 + Math.floor(rand() * 5) : 12 + Math.floor(rand() * 3);
        const min = Math.floor(rand() * 60);
        const orderDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour, min, 0));
        if (orderDate.getTime() > Date.now()) continue;

        const createdAt = orderDate.toISOString().replace('T', ' ').slice(0, 19);
        const prepMins = 8 + Math.floor(rand() * 14);
        const readyAt = new Date(orderDate.getTime() + prepMins * 60_000).toISOString().replace('T', ' ').slice(0, 19);
        const prepAt = new Date(orderDate.getTime() + 2 * 60_000).toISOString().replace('T', ' ').slice(0, 19);
        const servedAt = new Date(orderDate.getTime() + (prepMins + 3) * 60_000).toISOString().replace('T', ' ').slice(0, 19);

        const tbl = tables[Math.floor(rand() * tables.length)];
        const channel = channels[Math.floor(rand() * channels.length)];
        const lineCount = 1 + Math.floor(rand() * 3);
        let subtotal = 0;
        const chosenLines: Array<{ id: string; name: string; price: number; qty: number; total: number }> = [];
        for (let k = 0; k < lineCount; k++) {
          const it = items[Math.floor(rand() * items.length)];
          const qty = 1 + (rand() > 0.72 ? 1 : 0);
          const total = it.price * qty;
          subtotal += total;
          chosenLines.push({ id: it.id, name: it.name, price: it.price, qty, total });
        }
        const discount = rand() > 0.88 ? Math.round(subtotal * 0.1) : 0;
        const taxable = subtotal - discount;
        const sc = Math.round((taxable * scBps) / 10_000);
        const tax = Math.round(((taxable + sc) * 500) / 10_000);
        const grand = taxable + sc + tax;
        const isVoid = rand() > 0.97;
        const payMethod = payMethods[Math.floor(rand() * payMethods.length)];
        const orderId = generateId('ord');
        const inv = nextInvoiceNumber(restId, slug, orderDate);

        insertOrder.run(
          orderId, restId, inv, `seed_${orderId}`,
          channel === 'takeaway' ? null : tbl.id,
          channel === 'takeaway' ? 'Takeaway' : tbl.label,
          channel,
          isVoid ? 'voided' : 'served',
          isVoid ? 'refunded' : 'paid',
          payMethod,
          subtotal, discount, tax, sc, grand,
          createdAt, prepAt, readyAt, servedAt
        );
        for (const l of chosenLines) {
          insertOrderItem.run(generateId('oit'), restId, orderId, l.id, l.name, l.price, l.qty, l.total);
        }
      }
    }
  }

  seedOrdersFor(spiceId, 'spice-garden', spiceTables, sgItems, ['qr', 'qr', 'qr', 'pos', 'pos', 'takeaway'], 10, 0);
  seedOrdersFor(brewId, 'brew-bean', brewTables, bbItems, ['pos', 'pos', 'takeaway'], 7, 0);
  seedOrdersFor(royalId, 'royal-tandoor', royalTables, rtItems, ['qr', 'qr', 'pos', 'pos'], 8, 500);

  // Add 3 live active KDS tickets for Spice Garden so the Kitchen screen immediately feels alive
  const liveTickets = [
    { tbl: spiceTables[2], channel: 'qr', status: 'received', items: [sgItems[0], sgItems[8], sgItems[10]] },
    { tbl: spiceTables[5], channel: 'qr', status: 'preparing', items: [sgItems[4], sgItems[5], sgItems[8]] },
    { tbl: spiceTables[0], channel: 'pos', status: 'ready', items: [sgItems[2], sgItems[11]] },
  ];
  for (const t of liveTickets) {
    const oid = generateId('ord');
    const sub = t.items.reduce((s, it) => s + it.price, 0);
    const tax = Math.round(sub * 0.05);
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    db.prepare(`
      INSERT INTO orders (
        id, restaurant_id, invoice_number, idempotency_key, table_id, table_label,
        channel, status, payment_status, payment_method,
        subtotal_minor, discount_minor, tax_minor, service_charge_minor, total_minor, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', 'pending', ?, 0, ?, 0, ?, ?)
    `).run(oid, spiceId, nextInvoiceNumber(spiceId, 'spice-garden'), `live_${oid}`, t.tbl.id, t.tbl.label, t.channel, t.status, sub, tax, sub + tax, now);
    for (const it of t.items) {
      insertOrderItem.run(generateId('oit'), spiceId, oid, it.id, it.name, it.price, 1, it.price);
    }
  }

  // One live waiter service request
  db.prepare(`INSERT INTO service_requests (id, restaurant_id, table_id, table_label, type) VALUES (?, ?, ?, 'Table 4', 'bill')`).run(
    generateId('srv'), spiceId, spiceTables[3].id
  );

  writeAuditLog({
    restaurantId: spiceId,
    actorName: 'System Seeder',
    actorRole: 'system',
    action: 'DEMO_TENANT_INITIALIZED',
    entityType: 'restaurant',
    entityId: spiceId,
    metadata: { plan: 'pro', tables: 10 },
  });

  console.log('✅ Seed complete! Demo credentials:');
  console.log('   Super-Admin:   admin@restroboom.local / Admin@Restro2026!');
  console.log('   Pro Owner:     owner@spicegarden.demo / Demo@1234! (PINs: 1111 Owner, 2222 Mgr, 3333 Cashier, 4444 Kitchen)');
  console.log('   Starter+Addon: owner@brewbean.demo / Demo@1234!');
  console.log('   Ultimate:      owner@royaltandoor.demo / Demo@1234!');
}

// Allow running directly: npm run seed
if (import.meta.url === `file://${process.argv[1]}`) {
  seedDatabaseIfEmpty();
}
