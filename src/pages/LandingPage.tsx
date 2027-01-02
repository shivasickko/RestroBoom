import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  ChefHat,
  FileText,
  MonitorSmartphone,
  QrCode,
  ShieldCheck,
  Sparkles,
  Store,
  Zap,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { api } from '../lib/api';
import type { PlanDefinition } from '../types';

interface DemoItem {
  slug: string;
  name: string;
  tagline: string;
  cuisine: string;
  plan: string;
  posAnalyticsAddon: boolean;
  accentColor: string;
  qrPath: string;
}

export function LandingPage({
  onNavigate,
  isLoggedIn,
  userRole,
}: {
  onNavigate: (path: string) => void;
  isLoggedIn: boolean;
  userRole?: string;
}) {
  const [plans, setPlans] = useState<PlanDefinition[]>([]);
  const [addon, setAddon] = useState<{
    name: string;
    description: string;
    monthlyInr: number;
    annualInr: number;
    monthlyUsd: number;
    annualUsd: number;
  } | null>(null);
  const [demos, setDemos] = useState<DemoItem[]>([]);
  const [currency, setCurrency] = useState<'INR' | 'USD'>('INR');
  const [cycle, setCycle] = useState<'monthly' | 'annual'>('monthly');

  useEffect(() => {
    api<{ plans: PlanDefinition[]; addon: typeof addon }>('/api/public/plans')
      .then((res) => {
        setPlans(res.plans);
        setAddon(res.addon);
      })
      .catch(() => {});
    api<{ demos: DemoItem[] }>('/api/public/demos')
      .then((res) => setDemos(res.demos))
      .catch(() => {});
  }, []);

  const fmt = (inr: number, usd: number) =>
    currency === 'INR' ? `₹${inr.toLocaleString('en-IN')}` : `$${usd.toLocaleString('en-US')}`;

  return (
    <div className="min-h-screen bg-[#fafaf9] text-stone-900">
      {/* Header (solid bg for zero-lag mobile scrolling) */}
      <header className="safe-top sticky top-0 z-30 bg-[#fafaf9] border-b border-stone-200/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-5 h-14 sm:h-16 flex items-center justify-between gap-2">
          <button type="button" onClick={() => onNavigate('/')} className="tap-scale cursor-pointer shrink-0">
            <BrandLogo size="sm" />
          </button>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-stone-600">
            <a href="#features" className="hover:text-stone-900 transition">Platform</a>
            <a href="#demos" className="hover:text-stone-900 transition">Tayi Cafe Demo</a>
            <a href="#pricing" className="hover:text-stone-900 transition">Pricing</a>
            <button type="button" onClick={() => onNavigate('/brochure')} className="hover:text-stone-900 transition inline-flex items-center gap-1 cursor-pointer">
              <FileText className="w-3.5 h-3.5" /> Brochure
            </button>
            <button type="button" onClick={() => onNavigate('/login')} className="text-orange-700 font-bold hover:text-orange-800 transition cursor-pointer">
              Login
            </button>
          </nav>
          <div className="flex items-center gap-2 shrink-0">
            {isLoggedIn ? (
              <button
                type="button"
                onClick={() => onNavigate(userRole === 'super_admin' ? '/admin' : '/portal')}
                className="tap-scale px-3.5 py-2 rounded-xl bg-stone-900 text-white text-xs sm:text-sm font-bold hover:bg-stone-800 transition cursor-pointer"
              >
                Dashboard
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="tap-scale px-3 py-2 rounded-xl bg-white border border-stone-300 text-xs sm:text-sm font-bold text-stone-900 hover:bg-stone-100 transition cursor-pointer"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/signup')}
                  className="tap-scale px-3.5 py-2 rounded-xl bg-orange-600 text-white text-xs sm:text-sm font-bold hover:bg-orange-700 shadow-xs transition cursor-pointer"
                >
                  Free Trial
                </button>
              </>
            )}
          </div>
        </div>
        {/* Mobile thumb-friendly quick jump strip */}
        <div className="md:hidden flex gap-2 overflow-x-auto no-scrollbar px-4 pb-2.5">
          <a href="#demos" className="tap-scale shrink-0 px-3 py-1 rounded-full bg-orange-100 text-orange-800 text-[11px] font-bold">
            ☕ Tayi Cafe Demo
          </a>
          <a href="#features" className="tap-scale shrink-0 px-3 py-1 rounded-full bg-white border border-stone-200 text-stone-700 text-[11px] font-semibold">
            Features
          </a>
          <a href="#pricing" className="tap-scale shrink-0 px-3 py-1 rounded-full bg-white border border-stone-200 text-stone-700 text-[11px] font-semibold">
            Pricing
          </a>
          <button
            type="button"
            onClick={() => onNavigate('/brochure')}
            className="tap-scale shrink-0 px-3 py-1 rounded-full bg-white border border-stone-200 text-stone-700 text-[11px] font-semibold cursor-pointer"
          >
            Brochure PDF
          </button>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(234,88,12,0.12),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(180,83,9,0.08),transparent_55%)] pointer-events-none" />
        <div className="max-w-7xl mx-auto px-5 pt-16 pb-20 md:pt-24 md:pb-24 relative">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-orange-100/90 text-orange-800 text-xs font-bold tracking-wide uppercase mb-6">
              <Sparkles className="w-3.5 h-3.5" /> Approach B &bull; Unified QR + Lite Web POS + Analytics
            </span>
            <h1 className="font-serif-display text-5xl sm:text-6xl md:text-7xl leading-[1.03] text-stone-950 mb-6">
              Scan at the table. <br />
              <span className="italic text-orange-700">Run the whole floor</span> from one link.
            </h1>
            <p className="text-lg md:text-xl text-stone-600 max-w-2xl leading-relaxed mb-8">
              One multi-tenant platform powering branded QR menus, instant table ordering, a built-in
              <strong className="text-stone-900"> Lite Web POS (PWA)</strong>, live Kitchen Display, and real-time analytics — with <strong className="text-stone-900">0% commission</strong> and bank-grade security.
            </p>
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/signup')}
                className="tap-scale w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 min-h-[50px] rounded-2xl bg-stone-950 text-white font-bold hover:bg-stone-800 shadow-lg shadow-stone-900/15 transition cursor-pointer"
              >
                Launch Your Restaurant <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/brochure')}
                className="tap-scale w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 min-h-[50px] rounded-2xl bg-white border border-stone-300 text-stone-800 font-bold hover:bg-stone-50 transition cursor-pointer"
              >
                <FileText className="w-4 h-4 text-orange-600" /> View Sales Brochure
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="tap-scale inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl text-stone-600 text-sm font-bold hover:text-stone-900 transition cursor-pointer"
              >
                Demo Portal / Super-Admin →
              </button>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-16">
            {[
              { value: '0%', label: 'Commission per order', sub: 'Flat monthly or annual SaaS' },
              { value: '+10–22%', label: 'Avg. check size lift', sub: 'Photo upsells & modifiers' },
              { value: '15–24%', label: 'Faster table turns', sub: 'Zero wait for menus or bills' },
              { value: 'HMAC', label: 'Signed table QRs', sub: 'Blocks fake remote prank orders' },
            ].map((stat) => (
              <div key={stat.label} className="bg-white/90 rounded-2xl border border-stone-200 p-5 shadow-xs">
                <div className="text-2xl md:text-3xl font-black text-stone-950">{stat.value}</div>
                <div className="text-sm font-semibold text-stone-800 mt-1">{stat.label}</div>
                <div className="text-xs text-stone-500 mt-0.5">{stat.sub}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Platform Pillars */}
      <section id="features" className="max-w-7xl mx-auto px-5 py-20 border-t border-stone-200/70">
        <div className="max-w-2xl mb-12">
          <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight text-stone-950">
            Built to eliminate double-entry and churn
          </h2>
          <p className="text-stone-600 mt-3">
            Every QR table scan and walk-in counter bill flows into the exact same database—so kitchens stay synchronized and analytics update live without fragile third-party POS integrations.
          </p>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            { icon: QrCode, title: 'Anti-Spoof QR Ordering', desc: 'HMAC-SHA256 signed table URLs stop prank orders from home. Regenerate any leaked sticker in one click.' },
            { icon: MonitorSmartphone, title: 'Lite Web POS (PWA)', desc: 'Runs on any laptop, iPad, or Android tablet. Buffers orders offline if Wi-Fi drops and syncs with idempotency keys.' },
            { icon: ChefHat, title: 'Real-Time Kitchen Screen', desc: 'Instant Server-Sent Events push new QR and POS tickets straight to the kitchen with status & waiter-call alerts.' },
            { icon: BarChart3, title: 'Unified Sales Analytics', desc: 'Compare QR vs walk-in revenue, peak hours, slow movers, GST totals, payment splits, and shift Z-reports.' },
            { icon: ShieldCheck, title: 'Tenant-Isolated Security', desc: 'Server-side integer minor-unit pricing, strict restaurant scoping, scrypt hashing, TOTP MFA & immutable audit logs.' },
            { icon: Store, title: 'Super-Admin Platform Console', desc: 'Suspend non-paying tenants, switch plans, add Starter POS add-on, impersonate for support, and track MRR.' },
          ].map((feat) => {
            const Icon = feat.icon;
            return (
              <div key={feat.title} className="bg-white rounded-2xl border border-stone-200 p-6 hover:border-orange-300 hover:shadow-md transition">
                <div className="w-11 h-11 rounded-xl bg-orange-50 text-orange-700 flex items-center justify-center mb-4">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-stone-900 mb-1.5">{feat.title}</h3>
                <p className="text-sm text-stone-600 leading-relaxed">{feat.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Live Demo Restaurants */}
      {demos.length > 0 && (
        <section id="demos" className="max-w-7xl mx-auto px-5 py-16 border-t border-stone-200/70">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div>
              <h2 className="text-3xl font-extrabold text-stone-950">Try a live diner QR experience</h2>
              <p className="text-stone-600 mt-1.5">Featuring <strong className="text-stone-900">Tayi Cafe (Yelahanka, Bengaluru)</strong> with 47 menu items, exact 5% GST pricing, KDS, POS &amp; Analytics.</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="px-4 py-2 rounded-xl bg-orange-600 text-white text-sm font-bold hover:bg-orange-700 cursor-pointer self-start md:self-auto"
            >
              Open Restaurant Login →
            </button>
          </div>

          {demos.find((d) => d.slug === 'tayi-cafe') && (() => {
            const tayi = demos.find((d) => d.slug === 'tayi-cafe')!;
            return (
              <div className="mb-6 rounded-3xl bg-gradient-to-br from-stone-950 via-stone-900 to-orange-950 text-white p-6 md:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-xl border border-orange-900/50">
                <div className="max-w-xl">
                  <span className="inline-block text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full bg-orange-500/20 text-orange-300 border border-orange-400/30 mb-3">
                    Featured Pitch Demo &bull; Yelahanka, Bengaluru
                  </span>
                  <h3 className="font-serif-display text-4xl leading-none mb-2">{tayi.name}</h3>
                  <p className="text-sm text-stone-300 mb-4">{tayi.tagline}</p>
                  <div className="bg-black/35 border border-white/10 rounded-2xl p-3.5 text-xs font-mono space-y-1">
                    <div><span className="text-stone-400">Owner Login:</span> <span className="text-orange-300 font-bold">owner@tayicafe.demo</span></div>
                    <div><span className="text-stone-400">Password:</span> <span className="text-white font-bold">TayiCafe@2026!</span></div>
                    <div className="text-stone-400 pt-0.5">
                      PINs: <span className="text-stone-200">1111</span> Owner · <span className="text-stone-200">2222</span> Manager · <span className="text-stone-200">3333</span> Cashier · <span className="text-stone-200">4444</span> Kitchen
                    </div>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => onNavigate(tayi.qrPath)}
                    className="px-6 py-3 rounded-xl bg-orange-600 text-white text-sm font-bold hover:bg-orange-500 transition inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <QrCode className="w-4 h-4" /> Scan / Open Table 1 Menu
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/login')}
                    className="px-6 py-3 rounded-xl bg-white text-stone-950 text-sm font-bold hover:bg-stone-100 transition inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    Login to Tayi Cafe Dashboard <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })()}

          <div className="grid md:grid-cols-3 gap-5">
            {demos.filter((d) => d.slug !== 'tayi-cafe').map((d) => (
              <button
                key={d.slug}
                type="button"
                onClick={() => onNavigate(d.qrPath)}
                className="text-left group bg-white rounded-2xl border border-stone-200 overflow-hidden hover:shadow-lg transition cursor-pointer"
              >
                <div className="h-2.5" style={{ backgroundColor: d.accentColor }} />
                <div className="p-6">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-stone-100 text-stone-700">
                      {d.plan}{d.posAnalyticsAddon ? ' + POS Add-on' : ''}
                    </span>
                    <span className="text-xs text-stone-400 font-medium">{d.cuisine}</span>
                  </div>
                  <h3 className="text-xl font-bold text-stone-900 group-hover:text-orange-700 transition">{d.name}</h3>
                  <p className="text-sm text-stone-500 mt-1.5 line-clamp-2">{d.tagline}</p>
                  <div className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-stone-900 group-hover:gap-2.5 transition-all">
                    Scan / Open Table 1 <ArrowRight className="w-4 h-4 text-orange-600" />
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Pricing */}
      <section id="pricing" className="max-w-7xl mx-auto px-5 py-20 border-t border-stone-200/70">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
          <div>
            <h2 className="text-3xl md:text-4xl font-extrabold text-stone-950">Transparent subscription plans</h2>
            <p className="text-stone-600 mt-2">Default to monthly to reduce signup friction. Save ~16.7% (2 months free) on annual plans.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex bg-stone-200/70 p-1 rounded-xl">
              {(['INR', 'USD'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCurrency(c)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    currency === c ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                  }`}
                >
                  {c === 'INR' ? 'INR (₹)' : 'USD ($)'}
                </button>
              ))}
            </div>
            <div className="inline-flex bg-stone-200/70 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setCycle('monthly')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  cycle === 'monthly' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setCycle('annual')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  cycle === 'annual' ? 'bg-orange-600 text-white shadow-xs' : 'text-stone-600'
                }`}
              >
                Annual · 2 Mo Free
              </button>
            </div>
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-6">
          {plans.map((p) => {
            const featured = p.id === 'pro';
            const price = cycle === 'monthly'
              ? fmt(p.monthlyInr, p.monthlyUsd)
              : fmt(p.annualInr, p.annualUsd);
            const annualAlt = fmt(p.annualInr, p.annualUsd);
            return (
              <div
                key={p.id}
                className={`relative rounded-3xl p-7 border flex flex-col ${
                  featured
                    ? 'bg-stone-950 text-white border-stone-900 shadow-2xl shadow-stone-900/20'
                    : 'bg-white text-stone-900 border-stone-200'
                }`}
              >
                {p.badge && (
                  <span className="absolute -top-3 left-7 px-3 py-1 rounded-full bg-orange-600 text-white text-[11px] font-bold uppercase tracking-wider">
                    {p.badge}
                  </span>
                )}
                <h3 className="text-xl font-extrabold">{p.name}</h3>
                <p className={`text-sm mt-1 ${featured ? 'text-stone-400' : 'text-stone-500'}`}>{p.tagline}</p>
                <div className="mt-6 flex items-baseline gap-1">
                  <span className="text-4xl font-black">{price}</span>
                  <span className={`text-sm ${featured ? 'text-stone-400' : 'text-stone-500'}`}>
                    /{cycle === 'monthly' ? 'mo' : 'yr'}
                  </span>
                </div>
                <div className={`text-xs font-semibold mt-1 mb-6 ${featured ? 'text-orange-400' : 'text-orange-700'}`}>
                  {cycle === 'monthly'
                    ? `or ${annualAlt}/year (2 months free)`
                    : `approx ${fmt(Math.round(p.annualInr / 12), Math.round(p.annualUsd / 12))}/mo billed yearly`}
                </div>
                <ul className="space-y-2.5 text-sm mb-8 flex-1">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2.5">
                      <Check className={`w-4 h-4 shrink-0 mt-0.5 ${featured ? 'text-orange-400' : 'text-orange-600'}`} />
                      <span className={featured ? 'text-stone-200' : 'text-stone-700'}>{f}</span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => onNavigate(`/signup?plan=${p.id}&cycle=${cycle}`)}
                  className={`w-full py-3 rounded-xl font-bold text-sm transition cursor-pointer ${
                    featured
                      ? 'bg-orange-600 text-white hover:bg-orange-500'
                      : 'bg-stone-900 text-white hover:bg-stone-800'
                  }`}
                >
                  Start 14-Day {p.name} Trial
                </button>
              </div>
            );
          })}
        </div>

        {/* Starter Add-on Banner */}
        {addon && (
          <div className="mt-8 bg-orange-50 border-2 border-dashed border-orange-300 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0">
                <Zap className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-stone-900">Starter Optional Add-on: {addon.name}</h4>
                <p className="text-sm text-stone-600 mt-0.5">{addon.description}</p>
              </div>
            </div>
            <div className="text-left md:text-right shrink-0">
              <div className="text-2xl font-black text-orange-700">
                +{cycle === 'monthly' ? fmt(addon.monthlyInr, addon.monthlyUsd) : fmt(addon.annualInr, addon.annualUsd)}
                <span className="text-sm font-semibold">/{cycle === 'monthly' ? 'mo' : 'yr'}</span>
              </div>
              <div className="text-xs text-stone-500">Available on Starter plan anytime</div>
            </div>
          </div>
        )}
      </section>

      {/* Footer */}
      <footer className="bg-stone-950 text-stone-400 py-12 border-t border-stone-800">
        <div className="max-w-7xl mx-auto px-5 flex flex-col md:flex-row items-center justify-between gap-4">
          <BrandLogo dark />
          <div className="flex items-center gap-6 text-sm">
            <button type="button" onClick={() => onNavigate('/brochure')} className="hover:text-white cursor-pointer">Sales Brochure</button>
            <button type="button" onClick={() => onNavigate('/login')} className="hover:text-white cursor-pointer">Portal Login</button>
            <button type="button" onClick={() => onNavigate('/signup')} className="hover:text-white cursor-pointer">Create Account</button>
          </div>
          <p className="text-xs text-stone-500">Cloudflare-ready Hono + React PWA + Multi-Tenant DB</p>
        </div>
      </footer>
    </div>
  );
}
