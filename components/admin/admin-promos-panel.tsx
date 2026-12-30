'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/client';

type PromoRow = {
  code: string;
  title: string;
  kind: 'EVENT' | 'PARTNER';
  reward_type?: 'DISCOUNT' | 'PRO_DAYS';
  reward_days?: number;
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
  const [simAmount, setSimAmount] = useState(200000);
  const [simTier, setSimTier] = useState<'free-free' | 'mixed' | 'pro-pro'>('free-free');
  const [dmLocale, setDmLocale] = useState<'ID' | 'EN'>('ID');
  const [form, setForm] = useState({
    code: '',
    title: '',
    kind: 'PARTNER' as 'EVENT' | 'PARTNER',
    rewardType: 'DISCOUNT' as 'DISCOUNT' | 'PRO_DAYS',
    rewardDays: '7',
    partnerUsername: '',
    partnerName: '',
    minAmount: '100000',
    bonusPercent: '2',
    maxBonus: '3000',
    partnerBounty: '1000',
    partnerPercent: '0',
    partnerMaxBounty: '10000',
    firstTopupOnly: true,
    autoApply: false,
    maxUsesPerUser: '1',
    maxTotalUses: '',
    startsAt: '',
    endsAt: '',
  });

  const applyPreset = (preset: 'welcome' | 'flash' | 'partner' | 'protrial') => {
    if (preset === 'protrial') {
      setForm((c) => ({
        ...c,
        kind: 'EVENT',
        rewardType: 'PRO_DAYS',
        rewardDays: '7',
        code: 'WELCOMEPRO',
        title: '7-Day Market Pro Trial',
        minAmount: '100000',
        bonusPercent: '0',
        maxBonus: '0',
        firstTopupOnly: true,
        autoApply: true,
        maxUsesPerUser: '1',
      }));
    } else if (preset === 'welcome') {
      setForm((c) => ({
        ...c,
        kind: 'EVENT',
        rewardType: 'DISCOUNT',
        code: 'WELCOME2',
        title: 'First-Time Bonus',
        minAmount: '100000',
        bonusPercent: '2',
        maxBonus: '3000',
        firstTopupOnly: true,
        autoApply: true,
        maxUsesPerUser: '1',
      }));
    } else if (preset === 'flash') {
      setForm((c) => ({
        ...c,
        kind: 'EVENT',
        rewardType: 'DISCOUNT',
        code: 'FLASHSALE5',
        title: 'Flash Sale Bonus',
        minAmount: '150000',
        bonusPercent: '5',
        maxBonus: '10000',
        firstTopupOnly: false,
        autoApply: false,
        maxUsesPerUser: '1',
      }));
    } else {
      setForm((c) => ({
        ...c,
        kind: 'PARTNER',
        rewardType: 'PRO_DAYS',
        rewardDays: '7',
        code: '',
        title: 'Community 7-Day Pro Pass',
        minAmount: '100000',
        bonusPercent: '0',
        maxBonus: '0',
        partnerBounty: '1000',
        firstTopupOnly: true,
        autoApply: false,
        maxUsesPerUser: '1',
      }));
    }
  };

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
        rewardType: form.rewardType,
        rewardDays: form.rewardType === 'PRO_DAYS' ? Number(form.rewardDays) || 7 : 0,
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

  const simMin = Number(form.minAmount) || 0;
  const simIsProDays = form.rewardType === 'PRO_DAYS';
  const simPct = simIsProDays ? 0 : Number(form.bonusPercent) || 0;
  const simCap = simIsProDays ? 0 : Number(form.maxBonus) || 0;
  const simRawPartner = form.kind === 'PARTNER' ? Number(form.partnerBounty) || 0 : 0;
  const simEligible = simAmount >= simMin;
  const simRawBonus = simEligible && simPct > 0 && simCap > 0 ? Math.min(simCap, Math.floor((simAmount * simPct) / 100)) : 0;
  const simBuyerFeePct = simTier === 'pro-pro' ? 0.75 : simTier === 'mixed' ? 1.75 : 1.75;
  const simSellerFeePct = simTier === 'pro-pro' ? 0.75 : simTier === 'mixed' ? 0.75 : 1.75;
  const simBuyerFee = Math.max(2000, Math.round((simAmount * simBuyerFeePct) / 100));
  const simSellerFee = Math.max(1000, Math.round((simAmount * simSellerFeePct) / 100));
  const simTotalFee = simBuyerFee + simSellerFee;
  const simQrisFee = Math.ceil((simAmount * 0.7) / 100);
  const simMarginBudget = Math.max(0, simTotalFee - simQrisFee);
  const simPartner = simEligible ? Math.min(simRawPartner, simMarginBudget) : 0;
  const simCheckoutDiscount = Math.min(simBuyerFee, simRawBonus, Math.max(0, simMarginBudget - simPartner));
  const simCheckoutNet = simTotalFee - simQrisFee - simCheckoutDiscount - simPartner;
  const simTopupCost = simQrisFee + simRawBonus + simRawPartner;
  const simEffectiveRate = (simBuyerFeePct + simSellerFeePct) / 100;
  const simBreakEvenGmv = simEffectiveRate > 0 ? Math.ceil(simTopupCost / simEffectiveRate) : 0;

  return (
    <section className="admin-panel" style={{ marginTop: '24px' }} aria-label="Promos and Partner Codes">
      <header className="admin-panel-header">
        <div>
          <h2>Promos &amp; Partner Codes</h2>
          <p>
            Manage top-up bonuses, checkout fee discounts, and community partner referral codes.
          </p>
        </div>
        <button type="button" className="admin-refresh" onClick={() => void load()} disabled={loading}>
          Refresh
        </button>
      </header>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
        <button type="button" className="button secondary" onClick={() => applyPreset('protrial')}>
          Preset: 7-Day Pro Trial (Rp 0 Burn)
        </button>
        <button type="button" className="button secondary" onClick={() => applyPreset('welcome')}>
          Preset: First-Time Bonus (2%)
        </button>
        <button type="button" className="button secondary" onClick={() => applyPreset('flash')}>
          Preset: Flash Sale (5%)
        </button>
        <button type="button" className="button secondary" onClick={() => applyPreset('partner')}>
          Preset: Community Partner (Pro Pass)
        </button>
      </div>

      <form className="market-quick-profile-form" style={{ marginTop: '14px', maxWidth: '720px' }} onSubmit={(e) => void submit(e)}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px' }}>
          <label>
            Type
            <select
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value as 'EVENT' | 'PARTNER' })}
            >
              <option value="PARTNER">Partner / Referral Code</option>
              <option value="EVENT">Event / Flash Sale</option>
            </select>
          </label>
          <label>
            Reward
            <select
              value={form.rewardType}
              onChange={(e) => setForm({ ...form, rewardType: e.target.value as 'DISCOUNT' | 'PRO_DAYS' })}
            >
              <option value="PRO_DAYS">Market Pro Trial (Rp 0 Cost)</option>
              <option value="DISCOUNT">Fee Discount / Bonus Credits</option>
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
            Min Amount (IDR)
            <input type="number" min={10000} step={10000} value={form.minAmount} onChange={(e) => setForm({ ...form, minAmount: e.target.value })} />
          </label>
          {form.rewardType === 'PRO_DAYS' ? (
            <label>
              Market Pro Days
              <input type="number" min={1} max={90} value={form.rewardDays} onChange={(e) => setForm({ ...form, rewardDays: e.target.value })} />
            </label>
          ) : (
            <>
              <label>
                Member Bonus (%)
                <input type="number" min={0} max={50} step={0.5} value={form.bonusPercent} onChange={(e) => setForm({ ...form, bonusPercent: e.target.value })} />
              </label>
              <label>
                Max Bonus Cap (IDR)
                <input type="number" min={0} step={1000} value={form.maxBonus} onChange={(e) => setForm({ ...form, maxBonus: e.target.value })} />
              </label>
            </>
          )}
          <label>
            Uses / User
            <input type="number" min={1} max={50} value={form.maxUsesPerUser} onChange={(e) => setForm({ ...form, maxUsesPerUser: e.target.value })} />
          </label>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
            <input type="checkbox" checked={form.firstTopupOnly} onChange={(e) => setForm({ ...form, firstTopupOnly: e.target.checked })} />
            First order / top-up only
          </label>
          {form.kind === 'EVENT' && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
              <input type="checkbox" checked={form.autoApply} onChange={(e) => setForm({ ...form, autoApply: e.target.checked })} />
              Auto-apply on top-up
            </label>
          )}
          <button type="submit" className="button primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save Promo Code'}
          </button>
        </div>
      </form>

      <div
        style={{
          marginTop: '16px',
          padding: '14px',
          border: '1px solid var(--line)',
          borderRadius: '10px',
          background: 'var(--surface-raised)',
          display: 'grid',
          gap: '10px',
          maxWidth: '720px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
          <strong>Promo Margin Simulator</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            {[100000, 200000, 500000, 1000000].map((amt) => (
              <button
                key={amt}
                type="button"
                className={simAmount === amt ? 'button primary' : 'button secondary'}
                style={{ padding: '4px 10px', minHeight: '28px', fontSize: '12px' }}
                onClick={() => setSimAmount(amt)}
              >
                {idr(amt)}
              </button>
            ))}
            <select
              value={simTier}
              onChange={(e) => setSimTier(e.target.value as 'free-free' | 'mixed' | 'pro-pro')}
              style={{ minHeight: '28px', fontSize: '12px', padding: '2px 8px', borderRadius: '6px', border: '1px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)' }}
            >
              <option value="free-free">Free + Free (3.5%)</option>
              <option value="mixed">Free + Pro (2.5%)</option>
              <option value="pro-pro">Pro + Pro (1.5%)</option>
            </select>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', fontSize: '13px' }}>
          <div style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--line)', background: 'var(--surface)' }}>
            <strong>Direct Checkout (QRIS 0.7%)</strong>
            <div style={{ display: 'grid', gap: '3px', marginTop: '6px', opacity: 0.9 }}>
              <span>Platform fees: {idr(simTotalFee)}</span>
              <span>QRIS fee (0.7%): −{idr(simQrisFee)}</span>
              <span>Buyer fee discount: −{idr(simCheckoutDiscount)}</span>
              {simPartner > 0 && <span>Partner commission: −{idr(simPartner)}</span>}
              <strong style={{ color: simCheckoutNet >= 0 ? '#24724b' : '#b42318', marginTop: '4px' }}>
                Order 1 Net: {simCheckoutNet >= 0 ? `+${idr(simCheckoutNet)}` : idr(simCheckoutNet)}
              </strong>
            </div>
          </div>
          <div style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--line)', background: 'var(--surface)' }}>
            <strong>Credits Top-Up (QRIS 0.7%)</strong>
            <div style={{ display: 'grid', gap: '3px', marginTop: '6px', opacity: 0.9 }}>
              <span>QRIS fee (0.7%): −{idr(simQrisFee)}</span>
              <span>Bonus credits: −{idr(simRawBonus)}</span>
              {simPartner > 0 && <span>Partner commission: −{idr(simPartner)}</span>}
              <span>Total promo cost: {idr(simTopupCost)}</span>
              <strong style={{ marginTop: '4px' }}>
                Break-even GMV: {idr(simBreakEvenGmv)}
              </strong>
            </div>
          </div>
        </div>
      </div>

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
                <code>{p.code}</code> {p.title}{' '}
                <small style={{ opacity: 0.75 }}>({p.kind}{p.auto_apply ? ', Auto' : ''})</small>
              </strong>
              <small>
                Min {idr(p.min_amount)},{' '}
                {p.reward_type === 'PRO_DAYS'
                  ? `+${p.reward_days ?? 0} days Market Pro (Rp 0 cost)`
                  : `Bonus ${p.bonus_percent}% (cap ${idr(p.max_bonus)})`}
                {p.partnerUsername ? `, Partner @${p.partnerUsername} (+${idr(p.partner_bounty)})` : ''}
              </small>
              <small style={{ opacity: 0.8 }}>
                Uses: {p.total_uses}
                {p.max_total_uses ? ` / ${p.max_total_uses}` : ''}, Bonus paid: {idr(p.totalBonusPaid || 0)}, Commission paid: {idr(p.totalCommissionPaid || 0)}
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
        {!loading && promos.length === 0 && <p style={{ opacity: 0.7 }}>No promos configured yet.</p>}
      </div>

      <div
        style={{
          marginTop: '18px',
          padding: '14px',
          border: '1px solid var(--line)',
          borderRadius: '10px',
          background: 'var(--surface-raised)',
          display: 'grid',
          gap: '10px',
          maxWidth: '720px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <strong>Partner Outreach DM Template</strong>
          <div style={{ display: 'flex', gap: '6px' }}>
            {(['ID', 'EN'] as const).map((loc) => (
              <button
                key={loc}
                type="button"
                className={dmLocale === loc ? 'button primary' : 'button secondary'}
                style={{ padding: '4px 10px', minHeight: '28px', fontSize: '12px' }}
                onClick={() => setDmLocale(loc)}
              >
                {loc}
              </button>
            ))}
            <button
              type="button"
              className="button secondary"
              style={{ padding: '4px 10px', minHeight: '28px', fontSize: '12px' }}
              onClick={async () => {
                const code = (form.code || 'KODEGRUP').toUpperCase();
                const group = form.partnerName || (dmLocale === 'ID' ? 'grupnya' : 'your community');
                const bounty = idr(Number(form.partnerBounty) || 1000);
                const rewardId =
                  form.rewardType === 'PRO_DAYS'
                    ? `${Number(form.rewardDays) || 7} hari Market Pro gratis`
                    : `diskon biaya layanan`;
                const rewardEn =
                  form.rewardType === 'PRO_DAYS'
                    ? `${Number(form.rewardDays) || 7} days of Market Pro free`
                    : `a service fee discount`;
                const text =
                  dmLocale === 'ID'
                    ? `Halo min, salam kenal! Saya dari VivrePlay (platform marketplace & escrow khusus TCG Indonesia).\n\nSaya lihat ${group} aktif banget jual-belinya. Biar admin nggak repot pegang dana manual atau pusing cek mutasi pas tengah malam, kami mau ajak kerja sama:\n• Kami buatkan kode khusus grup (${code})\n• Member yang transaksi pertama kali pakai kode itu otomatis dapat ${rewardId} + proteksi rekber otomatis & ongkir terintegrasi\n• Admin tetap dapat komisi otomatis ${bounty} per transaksi pertama member tanpa perlu handle dana atau urus sengketa\n\nBoleh coba 1 minggu dulu min buat member yang mau transaksi aman?`
                    : `Hi! I'm reaching out from VivrePlay (TCG marketplace with automated escrow & integrated shipping).\n\nWe'd love to partner with ${group} so admins don't have to handle manual middleman transfers or disputes:\n• Exclusive group code (${code})\n• Members get ${rewardEn} on their first order with automated escrow\n• Admins automatically earn ${bounty} per qualifying member transaction, with no holding funds or checking screenshots\n\nOpen to a quick 1-week test with your group?`;
                await navigator.clipboard?.writeText(text);
                toast.success('DM template copied');
              }}
            >
              Copy DM
            </button>
          </div>
        </div>
        <pre
          style={{
            margin: 0,
            padding: '10px 12px',
            borderRadius: '8px',
            border: '1px solid var(--line)',
            background: 'var(--surface)',
            whiteSpace: 'pre-wrap',
            fontFamily: 'inherit',
            fontSize: '12.5px',
            lineHeight: 1.5,
          }}
        >
          {(() => {
            const code = (form.code || 'KODEGRUP').toUpperCase();
            const group = form.partnerName || (dmLocale === 'ID' ? 'grupnya' : 'your community');
            const bounty = idr(Number(form.partnerBounty) || 1000);
            const rewardId =
              form.rewardType === 'PRO_DAYS'
                ? `${Number(form.rewardDays) || 7} hari Market Pro gratis`
                : `diskon biaya layanan`;
            const rewardEn =
              form.rewardType === 'PRO_DAYS'
                ? `${Number(form.rewardDays) || 7} days of Market Pro free`
                : `a service fee discount`;
            return dmLocale === 'ID'
              ? `Halo min, salam kenal! Saya dari VivrePlay (platform marketplace & escrow khusus TCG Indonesia).\n\nSaya lihat ${group} aktif banget jual-belinya. Biar admin nggak repot pegang dana manual atau pusing cek mutasi pas tengah malam, kami mau ajak kerja sama:\n• Kami buatkan kode khusus grup (${code})\n• Member yang transaksi pertama kali pakai kode itu otomatis dapat ${rewardId} + proteksi rekber otomatis & ongkir terintegrasi\n• Admin tetap dapat komisi otomatis ${bounty} per transaksi pertama member tanpa perlu handle dana atau urus sengketa\n\nBoleh coba 1 minggu dulu min buat member yang mau transaksi aman?`
              : `Hi! I'm reaching out from VivrePlay (TCG marketplace with automated escrow & integrated shipping).\n\nWe'd love to partner with ${group} so admins don't have to handle manual middleman transfers or disputes:\n• Exclusive group code (${code})\n• Members get ${rewardEn} on their first order with automated escrow\n• Admins automatically earn ${bounty} per qualifying member transaction, with no holding funds or checking screenshots\n\nOpen to a quick 1-week test with your group?`;
          })()}
        </pre>
      </div>
    </section>
  );
}
