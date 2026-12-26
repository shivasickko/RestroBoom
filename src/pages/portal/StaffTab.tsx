import { useEffect, useState, type FormEvent } from 'react';
import { Shield, UserPlus } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { formatShortDate } from '../../lib/format';
import type { AuthState } from '../../types';

interface StaffRow {
  id: string;
  name: string;
  email: string;
  role: string;
  mfaEnabled: boolean;
  hasPin: boolean;
}

interface AuditRow {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  metadata: Record<string, unknown>;
  ipAddress: string;
  createdAt: string;
}

export function StaffTab({ auth }: { auth: AuthState }) {
  const canManage = ['owner', 'manager'].includes(auth.activeStaff.role) || Boolean(auth.impersonatedBy);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'manager' | 'cashier' | 'kitchen'>('cashier');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    if (!canManage) return;
    api<{ staff: StaffRow[] }>('/api/portal/staff').then((r) => setStaff(r.staff)).catch(() => {});
    api<{ logs: AuditRow[] }>('/api/portal/audit-logs').then((r) => setLogs(r.logs)).catch(() => {});
  };

  useEffect(load, [canManage]);

  if (!canManage) {
    return (
      <div className="bg-white rounded-2xl border border-stone-200 p-8 text-center text-sm text-stone-500">
        Only Owners and Managers can view staff accounts and immutable audit logs.
      </div>
    );
  }

  const addStaff = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api('/api/portal/staff', {
        method: 'POST',
        body: JSON.stringify({ name, email, role, password, pin }),
      });
      setName('');
      setEmail('');
      setPassword('');
      setPin('');
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to add staff.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-stone-950">Staff &amp; Immutable Audit Logs</h1>
        <p className="text-xs text-stone-500">Every void, refund, discount, PIN switch &amp; price change is permanently logged (DB triggers block DELETE/UPDATE).</p>
      </div>

      <form onSubmit={addStaff} className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3">
        <div className="text-xs font-extrabold uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
          <UserPlus className="w-3.5 h-3.5" /> Add Staff Member
        </div>
        {error && <div className="p-2.5 rounded-xl bg-red-50 text-xs font-semibold text-red-700">{error}</div>}
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Full Name" className="px-3 py-2 rounded-xl border border-stone-200 text-sm" />
          <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="px-3 py-2 rounded-xl border border-stone-200 text-sm" />
          <select value={role} onChange={(e) => setRole(e.target.value as 'manager' | 'cashier' | 'kitchen')} className="px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white">
            <option value="manager">Manager</option>
            <option value="cashier">Cashier</option>
            <option value="kitchen">Kitchen</option>
          </select>
          <input required type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (8+)" className="px-3 py-2 rounded-xl border border-stone-200 text-sm" />
          <input required pattern="\d{4,6}" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="PIN (4-6 digits)" className="px-3 py-2 rounded-xl border border-stone-200 text-sm" />
        </div>
        <button type="submit" className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold cursor-pointer">
          Create Staff Account
        </button>
      </form>

      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-100 font-bold text-sm">Active Team ({staff.length})</div>
        <div className="divide-y divide-stone-100">
          {staff.map((s) => (
            <div key={s.id} className="px-5 py-3 flex items-center justify-between text-sm">
              <div>
                <div className="font-bold text-stone-900">{s.name}</div>
                <div className="text-xs text-stone-500">{s.email}</div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded-full bg-stone-100 text-stone-700">{s.role}</span>
                {s.hasPin && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">PIN</span>}
                {s.mfaEnabled && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">MFA</span>}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-100 flex items-center justify-between">
          <span className="font-bold text-sm inline-flex items-center gap-1.5">
            <Shield className="w-4 h-4 text-emerald-600" /> Append-Only Audit Trail
          </span>
          <span className="text-[11px] text-stone-400">Latest 100 events</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-stone-50 text-stone-500 uppercase">
              <tr>
                <th className="text-left px-4 py-2.5">Time</th>
                <th className="text-left px-4 py-2.5">Actor</th>
                <th className="text-left px-4 py-2.5">Action</th>
                <th className="text-left px-4 py-2.5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 whitespace-nowrap text-stone-500">{formatShortDate(l.createdAt)}</td>
                  <td className="px-4 py-2.5 font-semibold text-stone-800">{l.actorName} <span className="text-stone-400 font-normal">({l.actorRole})</span></td>
                  <td className="px-4 py-2.5 font-mono font-bold text-orange-800">{l.action}</td>
                  <td className="px-4 py-2.5 font-mono text-stone-500 max-w-xs truncate">{JSON.stringify(l.metadata)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
