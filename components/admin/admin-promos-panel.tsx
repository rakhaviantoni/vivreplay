'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/client';

type PromoRow = {
  code: string;
  title: string;
  kind: 'EVENT' | 'PARTNER';
  partner_profile_id: string | null;
  partnerUsername: string | null;
  partner_name: string | null;
  min_amount: number;
  bonus_percent: number;
  max_bonus: number;
  partner_bounty: number;
  partner_percent: number;
  partner_max_bounty: number;
  first_topup_only: number;
  auto_apply: number;
  max_uses_per_user: number;
  max_total_uses: number | null;
  total_uses: number;
  starts_at: string | null;
  ends_at: string | null;
  active: number;
  totalBonusPaid: number;
  totalCommissionPaid: number;
};

const idr = (v: number) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(v);

export function AdminPromosPanel() {
  const [promos, setPromos] = useState<PromoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    code: '',
    title: '',
    kind: 'PARTNER' as 'EVENT' | 'PARTNER',
    partnerUsername: '',
    partnerName: '',
    minAmount: '100000',
    bonusPercent: '5',
    maxBonus: '10000',
    partnerBounty: '2500',
    partnerPercent: '0',
    partnerMaxBounty: '10000',
    firstTopupOnly: true,
    autoApply: false,
    maxUsesPerUser: '1',
    maxTotalUses: '',
    startsAt: '',
    endsAt: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ promos: PromoRow[] }>('/api/admin/promos');
      setPromos(res.promos ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load promos');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api('/api/admin/promos', {
        code: form.code,
        title: form.title,
        kind: form.kind,
        partnerUsername: form.kind === 'PARTNER' ? form.partnerUsername || null : null,
        partnerName: form.kind === 'PARTNER' ? form.partnerName || null : null,
        minAmount: Number(form.minAmount) || 100000,
        bonusPercent: Number(form.bonusPercent) || 0,
        maxBonus: Number(form.maxBonus) || 0,
        partnerBounty: form.kind === 'PARTNER' ? Number(form.partnerBounty) || 0 : 0,
        partnerPercent: form.kind === 'PARTNER' ? Number(form.partnerPercent) || 0 : 0,
        partnerMaxBounty: form.kind === 'PARTNER' ? Number(form.partnerMaxBounty) || 10000 : 0,
        firstTopupOnly: form.firstTopupOnly,
        autoApply: form.kind === 'EVENT' && form.autoApply,
        maxUsesPerUser: Number(form.maxUsesPerUser) || 1,
        maxTotalUses: form.maxTotalUses ? Number(form.maxTotalUses) : null,
        startsAt: form.startsAt || null,
        endsAt: form.endsAt || null,
        active: true,
      });
      toast.success(`Promo ${form.code.toUpperCase()} saved`);
      setForm((c) => ({ ...c, code: '', title: '', partnerUsername: '', partnerName: '' }));
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save promo');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (code: string, active: boolean) => {
    try {
      await api('/api/admin/promos', { code, active }, 'PATCH');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update promo');
    }
  };

  return (
    <section className="admin-panel" style={{ marginTop: '24px' }} aria-label="Credit Promos and Partner Codes">
      <header className="admin-panel-header">
        <div>
          <h2>Credit Promos &amp; FB Group Partner Codes</h2>
          <p>
            Create capped top-up bonus events (First Top-Up, Black Friday, Flash Sale) and FB Group Admin partner codes
            that credit commission to partners automatically when paid.
          </p>
        </div>
        <button type="button" className="admin-refresh" onClick={() => void load()} disabled={loading}>
          Refresh
        </button>
      </header>

      <form className="market-quick-profile-form" style={{ marginTop: '14px', maxWidth: '720px' }} onSubmit={(e) => void submit(e)}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
          <label>
            Type
            <select
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value as 'EVENT' | 'PARTNER' })}
            >
              <option value="PARTNER">FB Group / Partner Code</option>
              <option value="EVENT">Event / Flash Sale</option>
            </select>
          </label>
          <label>
            Promo Code
            <input
              required
              placeholder="OPTCGID / BLACKFRIDAY"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
            />
          </label>
          <label>
            Title
            <input
              required
              placeholder="OPTCG Indonesia Welcome Bonus"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </label>
        </div>

        {form.kind === 'PARTNER' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
            <label>
              Partner VivrePlay Username
              <input
                placeholder="@groupadmin"
                value={form.partnerUsername}
                onChange={(e) => setForm({ ...form, partnerUsername: e.target.value })}
              />
            </label>
            <label>
              Community / Group Name
              <input
                placeholder="OPTCG Indonesia FB"
                value={form.partnerName}
                onChange={(e) => setForm({ ...form, partnerName: e.target.value })}
              />
            </label>
            <label>
              Partner Bounty (IDR)
              <input
                type="number"
                min={0}
                value={form.partnerBounty}
                onChange={(e) => setForm({ ...form, partnerBounty: e.target.value })}
              />
            </label>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
          <label>
            Min Top-Up (IDR)
            <input type="number" min={10000} step={10000} value={form.minAmount} onChange={(e) => setForm({ ...form, minAmount: e.target.value })} />
          </label>
          <label>
            Member Bonus (%)
            <input type="number" min={0} max={50} step={0.5} value={form.bonusPercent} onChange={(e) => setForm({ ...form, bonusPercent: e.target.value })} />
          </label>
          <label>
            Max Bonus Cap (IDR)
            <input type="number" min={0} step={1000} value={form.maxBonus} onChange={(e) => setForm({ ...form, maxBonus: e.target.value })} />
          </label>
          <label>
            Uses / User
            <input type="number" min={1} max={50} value={form.maxUsesPerUser} onChange={(e) => setForm({ ...form, maxUsesPerUser: e.target.value })} />
          </label>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
            <input type="checkbox" checked={form.firstTopupOnly} onChange={(e) => setForm({ ...form, firstTopupOnly: e.target.checked })} />
            First top-up only
          </label>
          {form.kind === 'EVENT' && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
              <input type="checkbox" checked={form.autoApply} onChange={(e) => setForm({ ...form, autoApply: e.target.checked })} />
              Auto-apply without code
            </label>
          )}
          <button type="submit" className="button primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save Promo Code'}
          </button>
        </div>
      </form>

      <div style={{ marginTop: '18px', display: 'grid', gap: '10px' }}>
        {promos.map((p) => (
          <article
            key={p.code}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
              padding: '12px 14px',
              border: '1px solid var(--line)',
              borderRadius: '10px',
              background: 'var(--surface)',
            }}
          >
            <div style={{ display: 'grid', gap: '3px' }}>
              <strong>
                <code>{p.code}</code> · {p.title}{' '}
                <small style={{ opacity: 0.75 }}>({p.kind}{p.auto_apply ? ' · Auto' : ''})</small>
              </strong>
              <small>
                Min {idr(p.min_amount)} · Bonus {p.bonus_percent}% (cap {idr(p.max_bonus)})
                {p.partnerUsername ? ` · Partner @${p.partnerUsername} (+${idr(p.partner_bounty)})` : ''}
              </small>
              <small style={{ opacity: 0.8 }}>
                Uses: {p.total_uses}
                {p.max_total_uses ? ` / ${p.max_total_uses}` : ''} · Bonus paid: {idr(p.totalBonusPaid || 0)} · Commission paid: {idr(p.totalCommissionPaid || 0)}
              </small>
            </div>
            <button
              type="button"
              className="button secondary"
              onClick={() => void toggle(p.code, !p.active)}
            >
              {p.active ? 'Disable' : 'Enable'}
            </button>
          </article>
        ))}
        {!loading && promos.length === 0 && <p style={{ opacity: 0.7 }}>No credit promos configured yet.</p>}
      </div>
    </section>
  );
}
