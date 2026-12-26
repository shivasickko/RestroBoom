# RestroBoom — Multi-Tenant QR Menu, Lite Web POS (PWA) & Analytics SaaS

A production-focused **Approach B** restaurant platform built on **one shared multi-tenant codebase**:

- **Branded QR Digital Menus** — instant mobile menu with dietary/allergen tags, search, modifiers & 1-tap sold-out toggle.
- **Anti-Spoof Table QR Ordering** — every table sticker carries an `HMAC-SHA256` signed versioned token (prevents remote prank orders; 1-click regenerate invalidates leaked stickers).
- **Lite Web POS (PWA)** — runs on any PC, laptop, iPad, or Android tablet with an **offline-safe order queue**, integer minor-unit GST/tax math, sequential financial-year invoice numbering, and printable receipt.
- **Live Kitchen Display System (KDS)** — real-time tenant-isolated Server-Sent Events (SSE) push straight from diner QR & POS to the kitchen.
- **Unified Real-Time Analytics** — QR vs. POS revenue split, peak hours, top/slow-moving dishes, scan-to-order conversion, daily Z-report, and CSV export (Ultimate plan).
- **Super-Admin Console** — manage all restaurants, plans, Starter POS + Analytics add-on, billing cycles, account suspension, MRR/ARR, platform audit logs, and audited support impersonation.
- **Sales Brochure** — standalone print/PDF-ready brochure at [`public/brochure.html`](public/brochure.html) (and `/brochure` inside the app) with live INR/USD and Monthly/Annual toggles.

---

## Tech Stack

- **Backend:** [Hono](https://hono.dev/) (TypeScript, portable across Node.js & Cloudflare Workers), `zod`, `node:crypto`, `node:sqlite` (zero-config local dev)
- **Production Database:** PostgreSQL 15+ schema with **Row-Level Security (RLS)** and append-only audit triggers in [`db/postgres/schema.sql`](db/postgres/schema.sql)
- **Frontend:** React 19, Vite 7, TypeScript, Tailwind CSS v4, Recharts, Lucide Icons, `qrcode`, PWA (`manifest.webmanifest` + `sw.js`)
- **Edge & Deployment:** Cloudflare-ready (`wrangler.toml.example`) + multi-stage `Dockerfile` (AWS App Runner / ECS Fargate / Fly.io / Railway / Render)

---

## Quick Start (Local Development)

Requires **Node.js 24+**.

```bash
# 1. Install dependencies
npm install

# 2. Optional: copy environment template
cp .env.example .env

# 3. Run automated security & core algorithm tests
npm test

# 4. Start API server (port 8787) + Vite dev server (port 5173)
npm run dev
```

Open:
- **Landing & Pricing Site:** `http://localhost:5173`
- **Print-Ready Sales Brochure:** `http://localhost:5173/brochure` (or `/brochure.html`)
- **Login / Signup:** `http://localhost:5173/login` · `/signup`
- **Restaurant Portal:** `http://localhost:5173/portal`
- **Super-Admin Console:** `http://localhost:5173/admin`

### Production Build

```bash
npm run build   # Builds frontend -> dist/ and server -> dist-server/
npm start       # Serves API + built SPA on PORT (default 8787)
```

---

## Included Demo Restaurants (Dev Mode Only)

When `ENABLE_DEMO_SEED=true` (default outside `NODE_ENV=production`), the server automatically seeds 4 demo restaurants with 30 days of historical orders and live KDS tickets:

| Restaurant | Plan | Login Email | Password | Quick Staff PINs |
| :--- | :--- | :--- | :--- | :--- |
| **Tayi Cafe** *(Yelahanka, Bengaluru — 47 dishes)* | Pro (Annual) | `owner@tayicafe.demo` | `TayiCafe@2026!` | `1111` Owner · `2222` Mgr · `3333` Cashier · `4444` Kitchen |
| **Super-Admin Console** | Platform | `admin@restroboom.local` | `Admin@Restro2026!` | — |
| **Spice Garden** | Pro (Annual) | `owner@spicegarden.demo` | `Demo@1234!` | `1111`–`4444` |
| **Brew & Bean** | Starter + POS/Analytics Add-on | `owner@brewbean.demo` | `Demo@1234!` | `1111` |
| **Royal Tandoor** | Ultimate (Annual, promo `ROYAL15`) | `owner@royaltandoor.demo` | `Demo@1234!` | `1111` |

> Also available for Tayi Cafe: `manager@tayicafe.demo`, `cashier@tayicafe.demo`, `kitchen@tayicafe.demo` (same password `TayiCafe@2026!`).

---

## Security Controls Built In

- **Multi-Tenant Isolation:** Every portal query derives `restaurantId` strictly from the verified session (`db/postgres/schema.sql` enforces RLS in production).
- **Server-Side Pricing & Tax:** Clients send only item IDs, quantities & modifiers. The backend computes subtotals, discounts, service charge, and tax in **integer minor units (paise/cents)**.
- **Signed Revocable QR Codes:** `HMAC-SHA256` tokens bind `(restaurantId, tableId, tokenVersion)` — bumping `token_version` instantly revokes leaked table stickers.
- **Passwords, PINs & Sessions:** `scrypt` (`N=16384, r=8, p=1`) + random salt + constant-time verify; opaque session tokens stored as `SHA-256` hashes inside `HttpOnly`, `SameSite=Lax`, `Secure` (prod) cookies.
- **TOTP MFA (RFC 6238):** Secrets encrypted at rest with `AES-256-GCM`.
- **Immutable Audit Logs:** Database triggers block `UPDATE` and `DELETE` on `audit_logs`.
- **Idempotency & Rate Limiting:** Prevents duplicate bills on network retries/offline syncs and curbs brute-force/spam floods.

### Production Launch Checklist

1. Set `NODE_ENV=production` and **`ENABLE_DEMO_SEED=false`**.
2. Generate strong random 64-hex secrets for `QR_SIGNING_SECRET`, `SESSION_SECRET`, and `MFA_ENCRYPTION_KEY`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. Create your real Super-Admin account and enable TOTP MFA immediately:
   ```bash
   npm run create-admin
   ```
4. Provision managed **PostgreSQL** with [`db/postgres/schema.sql`](db/postgres/schema.sql) and daily backups.
5. Put your custom domain behind **Cloudflare** (HTTPS Strict, WAF rate limiting on `/api/auth/login` and `/api/public/menu/*/orders`, Bot Fight Mode, and R2 for menu images).
6. For multi-instance scaling, back the in-memory rate limiter (`server/middleware.ts`) and SSE broker (`server/realtime.ts`) with Redis or Cloudflare Durable Objects.

---

## Project Structure

```text
├── db/postgres/schema.sql   # Production PostgreSQL + Row-Level Security schema
├── public/
│   ├── brochure.html        # Standalone printable sales brochure
│   ├── manifest.webmanifest # PWA manifest
│   └── sw.js                # Offline-tolerant service worker
├── server/
│   ├── index.ts             # Hono entrypoint & static serving
│   ├── db.ts                # Local SQLite schema + immutable audit triggers
│   ├── crypto.ts            # scrypt, HMAC QR, SHA-256 sessions, AES-GCM, TOTP MFA
│   ├── pricing.ts           # Authoritative integer minor-unit pricing engine
│   ├── plans.ts             # Plan tiers, Starter add-on & capability matrix
│   ├── middleware.ts        # Auth, RBAC, tenant scoping, rate limiter, headers
│   ├── invoices.ts          # Atomic sequential FY invoice generator
│   ├── analytics.ts         # Unified QR + POS analytics & Z-report
│   ├── realtime.ts          # Tenant-isolated SSE pub/sub broker
│   ├── seed.ts              # Multi-tenant demo seeder (dev only)
│   ├── seedTayiCafe.ts      # Tayi Cafe (Yelahanka, Bengaluru) demo seed
│   ├── routes/              # auth, public, portal, admin
│   └── scripts/create-admin.ts
├── src/
│   ├── pages/               # Landing, Brochure, Diner, Login, Admin, Portal tabs
│   ├── components/          # BrandLogo, Modal, QRCard
│   └── lib/                 # API client, formatting, offline POS queue
├── tests/core.test.ts       # Automated security & core logic tests
├── Dockerfile               # Multi-stage production container
└── wrangler.toml.example    # Cloudflare Workers / R2 / Hyperdrive template
```

---

## License

Private / Proprietary — all rights reserved.
