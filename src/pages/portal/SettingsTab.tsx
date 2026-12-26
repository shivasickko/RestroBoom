import { useState, type FormEvent } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type { AuthState } from '../../types';

export function SettingsTab({ auth, onUpdated }: { auth: AuthState; onUpdated: () => void }) {
  const rest = auth.restaurant!;
  const isOwner = auth.activeStaff.role === 'owner' || Boolean(auth.impersonatedBy);

  const [name, setName] = useState(rest.name);
  const [tagline, setTagline] = useState(rest.tagline);
  const [address, setAddress] = useState(rest.address);
  const [gstNumber, setGstNumber] = useState(rest.gstNumber);
  const [accentColor, setAccentColor] = useState(rest.accentColor);
  const [taxPct, setTaxPct] = useState(String(rest.taxRateBps / 100));
  const [scPct, setScPct] = useState(String(rest.serviceChargeBps / 100));
  const [customDomain, setCustomDomain] = useState(rest.customDomain);
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');

  // MFA setup state
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaUri, setMfaUri] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaMsg, setMfaMsg] = useState('');

  const saveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSavedMsg('');
    try {
      await api('/api/portal/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          tagline,
          address,
          gstNumber,
          accentColor,
          taxRateBps: Math.round(Number(taxPct) * 100),
          serviceChargeBps: Math.round(Number(scPct) * 100),
          customDomain,
        }),
      });
      setSavedMsg('Restaurant settings saved.');
      onUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save settings.');
    }
  };

  const startMfa = async () => {
    const res = await api<{ secret: string; otpAuthUri: string }>('/api/auth/mfa/setup', { method: 'POST' });
    setMfaSecret(res.secret);
    setMfaUri(res.otpAuthUri);
    setMfaMsg('');
  };

  const confirmMfa = async () => {
    setError('');
    try {
      await api('/api/auth/mfa/verify', { method: 'POST', body: JSON.stringify({ code: mfaCode }) });
      setMfaMsg('Two-factor authentication (TOTP) enabled!');
      setMfaSecret('');
      onUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid code.');
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-extrabold text-stone-950">Settings, Branding &amp; Security</h1>
        <p className="text-xs text-stone-500">
          Plan: <strong className="uppercase">{rest.plan}</strong>{rest.posAnalyticsAddon ? ' + POS & Analytics Add-on' : ''} ({rest.billingCycle})
        </p>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">{error}</div>}
      {savedMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 inline-flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4" /> {savedMsg}
        </div>
      )}

      <form onSubmit={saveSettings} className="bg-white rounded-2xl border border-stone-200 p-6 space-y-4">
        <h2 className="font-bold text-stone-900">Restaurant Profile &amp; Tax Settings</h2>
        <div className="grid sm:grid-cols-2 gap-3.5">
          <div>
            <label className="text-xs font-bold text-stone-600 block mb-1">Restaurant Name</label>
            <input disabled={!isOwner} value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm disabled:bg-stone-50" />
          </div>
          <div>
            <label className="text-xs font-bold text-stone-600 block mb-1">Brand Accent Color</label>
            <div className="flex gap-2">
              <input disabled={!isOwner} type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="w-12 h-10 rounded-lg border border-stone-200" />
              <input disabled={!isOwner} value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="flex-1 px-3 py-2 rounded-xl border border-stone-200 text-sm font-mono" />
            </div>
          </div>
        </div>
        <div>
          <label className="text-xs font-bold text-stone-600 block mb-1">Menu Tagline</label>
          <input disabled={!isOwner} value={tagline} onChange={(e) => setTagline(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm disabled:bg-stone-50" />
        </div>
        <div className="grid sm:grid-cols-2 gap-3.5">
          <div>
            <label className="text-xs font-bold text-stone-600 block mb-1">Address (printed on receipts)</label>
            <input disabled={!isOwner} value={address} onChange={(e) => setAddress(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm disabled:bg-stone-50" />
          </div>
          <div>
            <label className="text-xs font-bold text-stone-600 block mb-1">GSTIN / Tax ID</label>
            <input disabled={!isOwner} value={gstNumber} onChange={(e) => setGstNumber(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm font-mono disabled:bg-stone-50" />
          </div>
        </div>
        <div className="grid sm:grid-cols-3 gap-3.5">
          <div>
            <label className="text-xs font-bold text-stone-600 block mb-1">Tax / GST (%)</label>
            <input disabled={!isOwner} type="number" step="0.1" value={taxPct} onChange={(e) => setTaxPct(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm disabled:bg-stone-50" />
          </div>
          <div>
            <label className="text-xs font-bold text-stone-600 block mb-1">Service Charge (%)</label>
            <input disabled={!isOwner} type="number" step="0.1" value={scPct} onChange={(e) => setScPct(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm disabled:bg-stone-50" />
          </div>
          <div>
            <label className="text-xs font-bold text-stone-600 block mb-1">Custom Domain (Ultimate)</label>
            <input disabled={!isOwner || !auth.capabilities?.customDomain} value={customDomain} onChange={(e) => setCustomDomain(e.target.value)} placeholder="menu.yourbrand.com" className="w-full px-3 py-2.5 rounded-xl border border-stone-200 text-sm disabled:bg-stone-50" />
          </div>
        </div>
        {isOwner && (
          <button type="submit" className="px-5 py-2.5 rounded-xl bg-orange-600 text-white text-sm font-bold hover:bg-orange-700 cursor-pointer">
            Save Restaurant Settings
          </button>
        )}
      </form>

      {/* Account TOTP MFA */}
      <div className="bg-white rounded-2xl border border-stone-200 p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-bold text-stone-900 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" /> Two-Factor Authentication (TOTP MFA)
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">Works with Google Authenticator, Authy, 1Password &amp; Apple Passwords. Encrypted at rest with AES-256-GCM.</p>
          </div>
          <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${auth.user.mfaEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
            {auth.user.mfaEnabled ? 'Enabled' : 'Not Enabled'}
          </span>
        </div>

        {mfaMsg && <div className="p-3 rounded-xl bg-emerald-50 text-xs font-semibold text-emerald-800">{mfaMsg}</div>}

        {!mfaSecret && !auth.user.mfaEnabled && (
          <button
            type="button"
            onClick={startMfa}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" /> Set Up Authenticator App
          </button>
        )}

        {mfaSecret && (
          <div className="bg-stone-50 rounded-xl p-4 space-y-3 border border-stone-200">
            <p className="text-xs text-stone-600">Add this Base32 key into your authenticator app (or use the URI):</p>
            <div className="font-mono text-sm font-bold bg-white p-2.5 rounded-lg border border-stone-200 select-all break-all">{mfaSecret}</div>
            <div className="text-[10px] font-mono text-stone-400 break-all">{mfaUri}</div>
            <div className="flex gap-2">
              <input
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter 6-digit code"
                className="flex-1 px-3 py-2 rounded-xl border border-stone-300 text-sm font-mono tracking-widest"
              />
              <button type="button" onClick={confirmMfa} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">
                Verify &amp; Enable
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
