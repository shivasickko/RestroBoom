import { useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { api, ApiError } from '../lib/api';
import type { AuthState, PlanId } from '../types';

export function LoginPage({
  mode = 'login',
  onSuccess,
  onNavigate,
}: {
  mode?: 'login' | 'signup';
  onSuccess: (state: AuthState) => void;
  onNavigate: (path: string) => void;
}) {
  const params = new URLSearchParams(window.location.search);
  const [tab, setTab] = useState<'login' | 'signup'>(mode);

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);

  // Signup state
  const [restaurantName, setRestaurantName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [cuisine, setCuisine] = useState('Cafe & Kitchen');
  const [plan, setPlan] = useState<PlanId>((params.get('plan') as PlanId) || 'pro');
  const [posAddon, setPosAddon] = useState(false);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>(
    params.get('cycle') === 'annual' ? 'annual' : 'monthly'
  );
  const [currency, setCurrency] = useState<'INR' | 'USD'>('INR');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, mfaCode: mfaRequired ? mfaCode : undefined }),
      });
      const json = (await res.json()) as Record<string, unknown>;
      if (res.status === 202 && json.mfaRequired) {
        setMfaRequired(true);
        return;
      }
      if (!res.ok) {
        setError(String(json.error || 'Login failed.'));
        if (json.mfaRequired) setMfaRequired(true);
        return;
      }
      onSuccess(json as unknown as AuthState);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api<AuthState>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          restaurantName,
          ownerName,
          email,
          password,
          plan,
          posAnalyticsAddon: plan === 'starter' && posAddon,
          billingCycle,
          currency,
          cuisine,
        }),
      });
      onSuccess(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Signup failed.');
    } finally {
      setBusy(false);
    }
  };

  const quickFill = (demoEmail: string, demoPw: string) => {
    setTab('login');
    setMfaRequired(false);
    setEmail(demoEmail);
    setPassword(demoPw);
  };

  return (
    <div className="min-h-screen bg-stone-100 flex flex-col">
      <div className="p-5 flex items-center justify-between max-w-5xl w-full mx-auto">
        <button type="button" onClick={() => onNavigate('/')} className="inline-flex items-center gap-2 text-sm font-semibold text-stone-600 hover:text-stone-900 cursor-pointer">
          <ArrowLeft className="w-4 h-4" /> Back to RestroBoom
        </button>
        <BrandLogo size="sm" />
      </div>

      <div className="flex-1 flex items-start md:items-center justify-center px-4 pb-8 md:p-5">
        <div className="max-w-4xl w-full grid md:grid-cols-5 bg-white rounded-3xl shadow-xl border border-stone-200 overflow-hidden">
          {/* Demo shortcuts & security info (shown BELOW form on phones!) */}
          <div className="order-2 md:order-1 md:col-span-2 bg-stone-950 text-white p-6 md:p-7 flex flex-col justify-between">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-600/20 text-orange-300 text-[11px] font-bold mb-5">
                <ShieldCheck className="w-3.5 h-3.5" /> Secured Workspace
              </div>
              <h2 className="font-serif-display text-3xl leading-tight mb-2">
                Manage every table, ticket &amp; rupee.
              </h2>
              <p className="text-xs text-stone-400 leading-relaxed">
                Passwords hashed with scrypt, opaque SHA-256 sessions in HTTP-only cookies, optional TOTP MFA, and strict per-restaurant isolation.
              </p>
            </div>

            <div className="mt-8 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-widest text-stone-500 mb-2">
                One-Click Demo Logins (Dev Seed)
              </div>
              {[
                { label: '☕ Tayi Cafe — Yelahanka (Pro Demo)', email: 'owner@tayicafe.demo', pw: 'TayiCafe@2026!', sub: '47 real dishes · QR + POS + KDS + Analytics' },
                { label: 'Super-Admin Console', email: 'admin@restroboom.local', pw: 'Admin@Restro2026!', sub: 'Manage all restaurants & MRR' },
                { label: 'Spice Garden (Pro)', email: 'owner@spicegarden.demo', pw: 'Demo@1234!', sub: 'QR + POS + KDS + Analytics' },
                { label: 'Brew & Bean (Starter + Add-on)', email: 'owner@brewbean.demo', pw: 'Demo@1234!', sub: 'View QR + Lite POS + Analytics' },
                { label: 'Royal Tandoor (Ultimate)', email: 'owner@royaltandoor.demo', pw: 'Demo@1234!', sub: 'Promos + CSV Export + All' },
              ].map((d) => (
                <button
                  key={d.email}
                  type="button"
                  onClick={() => quickFill(d.email, d.pw)}
                  className={`w-full text-left px-3 py-2 rounded-xl border transition cursor-pointer ${
                    d.email === 'owner@tayicafe.demo'
                      ? 'bg-orange-950/60 border-orange-500/70 hover:border-orange-400'
                      : 'bg-stone-900 border-stone-800 hover:border-orange-500/60'
                  }`}
                >
                  <div className="text-xs font-bold text-white">{d.label}</div>
                  <div className="text-[11px] text-stone-300">{d.sub}</div>
                  {d.email === 'owner@tayicafe.demo' && (
                    <div className="text-[10px] font-mono text-orange-300 mt-1">
                      owner@tayicafe.demo · TayiCafe@2026!
                    </div>
                  )}
                </button>
              ))}
              <p className="text-[10px] text-stone-400 pt-1 leading-relaxed">
                <strong className="text-orange-300">Tayi Cafe Staff PINs:</strong>{' '}
                <code className="text-stone-200">1111</code> Owner · <code className="text-stone-200">2222</code> Mgr · <code className="text-stone-200">3333</code> Cashier · <code className="text-stone-200">4444</code> Kitchen
              </p>
            </div>
          </div>

          {/* Auth forms (shown FIRST on phones for immediate focus!) */}
          <div className="order-1 md:order-2 md:col-span-3 p-6 md:p-9">
            <div className="inline-flex bg-stone-100 p-1 rounded-xl mb-6">
              <button
                type="button"
                onClick={() => { setTab('login'); setError(''); }}
                className={`px-5 py-2 rounded-lg text-sm font-bold transition cursor-pointer ${tab === 'login' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500'}`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setTab('signup'); setError(''); }}
                className={`px-5 py-2 rounded-lg text-sm font-bold transition cursor-pointer ${tab === 'signup' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500'}`}
              >
                Start Free Trial
              </button>
            </div>

            {error && (
              <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">{error}</div>
            )}

            {tab === 'login' ? (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-stone-700 block mb-1">Email address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@restaurant.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-stone-700 block mb-1">Password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                  />
                </div>
                {mfaRequired && (
                  <div className="p-3.5 rounded-xl bg-orange-50 border border-orange-200">
                    <label className="text-xs font-bold text-orange-900 flex items-center gap-1.5 mb-1.5">
                      <KeyRound className="w-3.5 h-3.5" /> 6-digit Authenticator Code (MFA)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="123456"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-orange-300 bg-white text-center tracking-[0.4em] font-mono text-lg"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3 rounded-xl bg-orange-600 text-white font-bold text-sm hover:bg-orange-700 disabled:opacity-50 transition cursor-pointer"
                >
                  {busy ? 'Signing in…' : mfaRequired ? 'Verify MFA & Enter' : 'Sign In to Dashboard'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleSignup} className="space-y-3.5">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">Restaurant Name</label>
                    <input
                      required
                      value={restaurantName}
                      onChange={(e) => setRestaurantName(e.target.value)}
                      placeholder="e.g., Saffron Bistro"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">Owner Name</label>
                    <input
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Your full name"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm"
                    />
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">Work Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@bistro.com"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">Password (min 8 chars)</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create strong password"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm"
                    />
                  </div>
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">Plan</label>
                    <select value={plan} onChange={(e) => setPlan(e.target.value as PlanId)} className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm bg-white">
                      <option value="starter">Starter</option>
                      <option value="pro">Pro (Recommended)</option>
                      <option value="ultimate">Ultimate</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">Billing</label>
                    <select value={billingCycle} onChange={(e) => setBillingCycle(e.target.value as 'monthly' | 'annual')} className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm bg-white">
                      <option value="monthly">Monthly</option>
                      <option value="annual">Annual (2 Mo Free)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">Currency</label>
                    <select value={currency} onChange={(e) => setCurrency(e.target.value as 'INR' | 'USD')} className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm bg-white">
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                    </select>
                  </div>
                </div>
                {plan === 'starter' && (
                  <label className="flex items-center gap-2.5 p-3 rounded-xl bg-orange-50 border border-orange-200 text-xs font-semibold text-orange-950 cursor-pointer">
                    <input type="checkbox" checked={posAddon} onChange={(e) => setPosAddon(e.target.checked)} className="accent-orange-600" />
                    Add Lite POS + Unified Analytics Add-on (+₹399/mo or +$14/mo)
                  </label>
                )}
                <div>
                  <label className="text-xs font-bold text-stone-700 block mb-1">Cuisine / Type</label>
                  <input value={cuisine} onChange={(e) => setCuisine(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm" />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-3 rounded-xl bg-stone-950 text-white font-bold text-sm hover:bg-stone-800 disabled:opacity-50 transition cursor-pointer"
                >
                  {busy ? 'Creating Workspace…' : 'Create 14-Day Free Trial'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
