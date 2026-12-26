import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import {
  decryptAtRest,
  encryptAtRest,
  generateSessionToken,
  generateTotpCode,
  generateTotpSecret,
  hashSecret,
  hashSessionToken,
  signTableToken,
  verifySecret,
  verifyTableToken,
  verifyTotpCode,
} from '../server/crypto.js';
import { setDbForTests } from '../server/db.js';
import { writeAuditLog } from '../server/audit.js';
import { nextInvoiceNumber } from '../server/invoices.js';
import { getEffectiveCapabilities } from '../server/plans.js';
import { calculateAuthoritativeOrder, type AuthoritativeMenuItem } from '../server/pricing.js';

describe('RestroBoom Cryptographic & Security Controls', () => {
  it('hashes and verifies passwords/PINs using scrypt with random salts', () => {
    const h1 = hashSecret('StrongPass!2026');
    const h2 = hashSecret('StrongPass!2026');
    assert.ok(h1.startsWith('scrypt$'));
    assert.notEqual(h1, h2, 'Each hash must use a unique random salt');
    assert.equal(verifySecret('StrongPass!2026', h1), true);
    assert.equal(verifySecret('WrongPass', h1), false);
    assert.equal(verifySecret('1234', null), false);
  });

  it('signs and verifies QR table tokens and rejects tampering or stale versions', () => {
    const tokV1 = signTableToken('rst_a', 'tbl_5', 1);
    assert.equal(verifyTableToken('rst_a', 'tbl_5', 1, tokV1), true);
    assert.equal(verifyTableToken('rst_a', 'tbl_6', 1, tokV1), false, 'Different table must fail');
    assert.equal(verifyTableToken('rst_b', 'tbl_5', 1, tokV1), false, 'Different tenant must fail');
    assert.equal(verifyTableToken('rst_a', 'tbl_5', 2, tokV1), false, 'Bumped version must revoke old QR');
    assert.equal(verifyTableToken('rst_a', 'tbl_5', 1, tokV1 + 'x'), false, 'Modified sig must fail');
  });

  it('hashes opaque session tokens with SHA-256 deterministically', () => {
    const raw = generateSessionToken();
    assert.ok(raw.length >= 40);
    assert.equal(hashSessionToken(raw), hashSessionToken(raw));
    assert.notEqual(hashSessionToken(raw), raw);
  });

  it('encrypts and decrypts MFA secrets at rest using AES-256-GCM', () => {
    const secret = generateTotpSecret();
    const enc = encryptAtRest(secret);
    assert.notEqual(enc, secret);
    assert.equal(decryptAtRest(enc), secret);
    // Tampered ciphertext must throw
    assert.throws(() => decryptAtRest(enc.slice(0, -2) + '00'));
  });

  it('generates and verifies RFC 6238 TOTP codes', () => {
    const secret = generateTotpSecret();
    const code = generateTotpCode(secret);
    assert.match(code, /^\d{6}$/);
    assert.equal(verifyTotpCode(secret, code), true);
    assert.equal(verifyTotpCode(secret, '000000' === code ? '111111' : '000000'), false);
  });
});

describe('Authoritative Server-Side Pricing & Plan Gating', () => {
  const menu = new Map<string, AuthoritativeMenuItem>([
    [
      'itm_1',
      {
        id: 'itm_1',
        name: 'Paneer Tikka',
        priceMinor: 34900,
        available: true,
        modifiers: [
          {
            id: 'mod_g',
            name: 'Spice',
            required: true,
            options: [
              { id: 'mild', name: 'Mild', priceMinor: 0 },
              { id: 'cheese', name: 'Extra Cheese', priceMinor: 5000 },
            ],
          },
        ],
      },
    ],
    [
      'itm_out',
      { id: 'itm_out', name: 'Sold Out Special', priceMinor: 10000, available: false, modifiers: [] },
    ],
  ]);

  it('recalculates exact integer minor-unit subtotal, modifiers, discount, and GST tax', () => {
    const res = calculateAuthoritativeOrder({
      requests: [{ menuItemId: 'itm_1', quantity: 2, modifierOptionIds: ['cheese'] }],
      menuMap: menu,
      taxRateBps: 500,
      discountMinorRequested: 9800,
    });
    // (34900 + 5000) * 2 = 79800; minus 9800 = 70000; 5% GST = 3500; total = 73500
    assert.equal(res.subtotalMinor, 79800);
    assert.equal(res.discountMinor, 9800);
    assert.equal(res.taxMinor, 3500);
    assert.equal(res.totalMinor, 73500);
  });

  it('rejects sold-out items, missing required modifiers, and clamps excessive discounts', () => {
    assert.throws(() =>
      calculateAuthoritativeOrder({ requests: [{ menuItemId: 'itm_out', quantity: 1 }], menuMap: menu, taxRateBps: 500 })
    );
    assert.throws(() =>
      calculateAuthoritativeOrder({ requests: [{ menuItemId: 'itm_1', quantity: 1 }], menuMap: menu, taxRateBps: 500 })
    );
    const clamped = calculateAuthoritativeOrder({
      requests: [{ menuItemId: 'itm_1', quantity: 1, modifierOptionIds: ['mild'] }],
      menuMap: menu,
      taxRateBps: 500,
      discountMinorRequested: 999999,
    });
    assert.equal(clamped.discountMinor, 34900);
    assert.equal(clamped.totalMinor, 0);
  });

  it('enforces plan capability matrix including Starter + POS/Analytics add-on', () => {
    const starter = getEffectiveCapabilities('starter', false);
    assert.equal(starter.qrMenu, true);
    assert.equal(starter.pos, false);
    assert.equal(starter.analytics, false);
    assert.equal(starter.qrOrdering, false);

    const starterAddon = getEffectiveCapabilities('starter', true);
    assert.equal(starterAddon.pos, true);
    assert.equal(starterAddon.analytics, true);
    assert.equal(starterAddon.qrOrdering, false, 'Add-on does not grant QR ordering');

    const pro = getEffectiveCapabilities('pro', false);
    assert.equal(pro.qrOrdering, true);
    assert.equal(pro.kds, true);
    assert.equal(pro.pos, true);
    assert.equal(pro.analytics, true);
    assert.equal(pro.exportCsv, false);

    const ultimate = getEffectiveCapabilities('ultimate', false);
    assert.equal(ultimate.exportCsv, true);
    assert.equal(ultimate.promos, true);
    assert.equal(ultimate.customDomain, true);
  });
});

describe('Database Integrity: Invoices & Immutable Audit Logs', () => {
  it('generates monotonic sequential invoice numbers per tenant & blocks audit_logs mutation', () => {
    const mem = new DatabaseSync(':memory:');
    setDbForTests(mem);
    mem.prepare(`INSERT INTO restaurants (id, slug, name) VALUES ('r1', 'spice-garden', 'Spice')`).run();
    mem.prepare(`INSERT INTO restaurants (id, slug, name) VALUES ('r2', 'brew-bean', 'Brew')`).run();

    const date = new Date('2026-12-26T10:00:00Z');
    assert.equal(nextInvoiceNumber('r1', 'spice-garden', date), 'RB/SPIC/26-27/0001');
    assert.equal(nextInvoiceNumber('r1', 'spice-garden', date), 'RB/SPIC/26-27/0002');
    assert.equal(nextInvoiceNumber('r2', 'brew-bean', date), 'RB/BREW/26-27/0001');

    writeAuditLog({
      restaurantId: 'r1',
      actorName: 'Owner',
      actorRole: 'owner',
      action: 'ORDER_VOIDED',
      entityType: 'order',
      entityId: 'ord_1',
    });

    assert.throws(() => mem.prepare(`UPDATE audit_logs SET action = 'FAKE'`).run(), /append-only/);
    assert.throws(() => mem.prepare(`DELETE FROM audit_logs`).run(), /append-only/);
  });
});
