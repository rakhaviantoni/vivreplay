import type { D1Database } from '@cloudflare/workers-types';
import { addCredits, ensureCreditSchema } from './credits';

export type CreditPromoKind = 'EVENT' | 'PARTNER';
export type PromoRewardType = 'DISCOUNT' | 'PRO_DAYS';

export interface CreditPromoRecord {
  code: string;
  title: string;
  kind: CreditPromoKind;
  rewardType: PromoRewardType;
  rewardDays: number;
  partnerProfileId: string | null;
  partnerName: string | null;
  minAmount: number;
  bonusPercent: number;
  maxBonus: number;
  partnerBounty: number;
  partnerPercent: number;
  partnerMaxBounty: number;
  firstTopupOnly: boolean;
  autoApply: boolean;
  maxUsesPerUser: number;
  maxTotalUses: number | null;
  totalUses: number;
  startsAt: string | null;
  endsAt: string | null;
  active: boolean;
  createdAt: string;
}

export interface PromoPreviewResult {
  eligible: boolean;
  code: string | null;
  title: string | null;
  kind: CreditPromoKind | null;
  rewardType?: PromoRewardType;
  rewardDays?: number;
  partnerName: string | null;
  bonusAmount: number;
  minAmount: number;
  reason?: string;
}

export interface AvailableTopupPromo {
  code: string;
  title: string;
  rewardType: PromoRewardType;
  rewardDays: number;
  bonusPercent: number;
  maxBonus: number;
  minAmount: number;
  firstTopupOnly: boolean;
  endsAt: string | null;
  eligible: boolean;
  bonusAmount: number;
  reason?: string;
}

let promoSchemaReady = false;

export async function ensurePromoSchema(db: D1Database): Promise<void> {
  if (promoSchemaReady) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS credit_promo_codes (
      code TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'EVENT',
      reward_type TEXT NOT NULL DEFAULT 'DISCOUNT',
      reward_days INTEGER NOT NULL DEFAULT 0,
      partner_profile_id TEXT,
      partner_name TEXT,
      min_amount INTEGER NOT NULL DEFAULT 100000,
      bonus_percent REAL NOT NULL DEFAULT 5,
      max_bonus INTEGER NOT NULL DEFAULT 10000,
      partner_bounty INTEGER NOT NULL DEFAULT 0,
      partner_percent REAL NOT NULL DEFAULT 0,
      partner_max_bounty INTEGER NOT NULL DEFAULT 10000,
      first_topup_only INTEGER NOT NULL DEFAULT 1,
      auto_apply INTEGER NOT NULL DEFAULT 0,
      max_uses_per_user INTEGER NOT NULL DEFAULT 1,
      max_total_uses INTEGER,
      total_uses INTEGER NOT NULL DEFAULT 0,
      starts_at TEXT,
      ends_at TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS credit_promo_redemptions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      profile_id TEXT NOT NULL,
      order_id TEXT NOT NULL UNIQUE,
      bonus_amount INTEGER NOT NULL DEFAULT 0,
      partner_profile_id TEXT,
      partner_commission INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_credit_promo_redemptions_code ON credit_promo_redemptions(code, profile_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_credit_promo_redemptions_partner ON credit_promo_redemptions(partner_profile_id, created_at DESC)'),
  ]);
  const cols = await db.prepare('PRAGMA table_info(credit_promo_codes)').all<{ name: string }>();
  const colNames = new Set((cols.results ?? []).map((c) => c.name));
  if (!colNames.has('reward_type')) {
    await db.prepare("ALTER TABLE credit_promo_codes ADD COLUMN reward_type TEXT NOT NULL DEFAULT 'DISCOUNT'").run().catch(() => {});
  }
  if (!colNames.has('reward_days')) {
    await db.prepare('ALTER TABLE credit_promo_codes ADD COLUMN reward_days INTEGER NOT NULL DEFAULT 0').run().catch(() => {});
  }
  promoSchemaReady = true;
}

export function normalizePromoCode(raw: string | null | undefined): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

function mapPromoRow(row: Record<string, unknown>): CreditPromoRecord {
  return {
    code: String(row.code),
    title: String(row.title),
    kind: String(row.kind).toUpperCase() === 'PARTNER' ? 'PARTNER' : 'EVENT',
    rewardType: String(row.reward_type ?? 'DISCOUNT').toUpperCase() === 'PRO_DAYS' ? 'PRO_DAYS' : 'DISCOUNT',
    rewardDays: Math.max(0, Number(row.reward_days ?? 0)),
    partnerProfileId: row.partner_profile_id ? String(row.partner_profile_id) : null,
    partnerName: row.partner_name ? String(row.partner_name) : null,
    minAmount: Number(row.min_amount ?? 0),
    bonusPercent: Number(row.bonus_percent ?? 0),
    maxBonus: Number(row.max_bonus ?? 0),
    partnerBounty: Number(row.partner_bounty ?? 0),
    partnerPercent: Number(row.partner_percent ?? 0),
    partnerMaxBounty: Number(row.partner_max_bounty ?? 0),
    firstTopupOnly: Boolean(row.first_topup_only),
    autoApply: Boolean(row.auto_apply),
    maxUsesPerUser: Number(row.max_uses_per_user ?? 1),
    maxTotalUses: row.max_total_uses === null || row.max_total_uses === undefined ? null : Number(row.max_total_uses),
    totalUses: Number(row.total_uses ?? 0),
    startsAt: row.starts_at ? String(row.starts_at) : null,
    endsAt: row.ends_at ? String(row.ends_at) : null,
    active: Boolean(row.active),
    createdAt: String(row.created_at ?? ''),
  };
}

export function computePromoBonus(amount: number, promo: Pick<CreditPromoRecord, 'bonusPercent' | 'maxBonus'>): number {
  if (amount <= 0 || promo.bonusPercent <= 0 || promo.maxBonus <= 0) return 0;
  return Math.min(Math.round(promo.maxBonus), Math.floor((amount * promo.bonusPercent) / 100));
}

export function computePartnerCommission(
  amount: number,
  promo: Pick<CreditPromoRecord, 'partnerBounty' | 'partnerPercent' | 'partnerMaxBounty' | 'partnerProfileId'>,
): number {
  if (!promo.partnerProfileId || amount <= 0) return 0;
  const fromPercent = promo.partnerPercent > 0 ? Math.floor((amount * promo.partnerPercent) / 100) : 0;
  const total = Math.max(0, Math.round(promo.partnerBounty) + fromPercent);
  const cap = promo.partnerMaxBounty > 0 ? Math.round(promo.partnerMaxBounty) : total;
  return Math.min(cap, total);
}

async function checkPromoEligibility(
  db: D1Database,
  promo: CreditPromoRecord,
  profileId: string,
  amount: number,
  scope: 'topup' | 'checkout' = 'topup',
): Promise<{ ok: true; bonusAmount: number } | { ok: false; reason: string }> {
  if (!promo.active) return { ok: false, reason: 'This promo code is no longer active.' };
  const nowMs = Date.now();
  if (promo.startsAt && Date.parse(promo.startsAt) > nowMs) {
    return { ok: false, reason: 'This promo has not started yet.' };
  }
  if (promo.endsAt && Date.parse(promo.endsAt) <= nowMs) {
    return { ok: false, reason: 'This promo has expired.' };
  }
  if (promo.partnerProfileId && promo.partnerProfileId === profileId) {
    return { ok: false, reason: 'You cannot use your own referral code.' };
  }
  if (promo.maxTotalUses !== null && promo.totalUses >= promo.maxTotalUses) {
    return { ok: false, reason: 'This promo code has reached its usage limit.' };
  }
  if (amount < promo.minAmount) {
    return {
      ok: false,
      reason: `Minimum ${scope === 'checkout' ? 'order' : 'top-up'} for ${promo.code} is Rp ${promo.minAmount.toLocaleString('id-ID')}.`,
    };
  }

  await ensureCreditSchema(db);
  const [userUsesRow, priorTopupRow, priorOrderRow] = await Promise.all([
    db
      .prepare('SELECT COUNT(*) AS total FROM credit_promo_redemptions WHERE code = ? AND profile_id = ?')
      .bind(promo.code, profileId)
      .first<{ total: number }>(),
    promo.firstTopupOnly
      ? db
          .prepare("SELECT COUNT(*) AS total FROM market_credit_ledger WHERE profile_id = ? AND kind = 'TOPUP'")
          .bind(profileId)
          .first<{ total: number }>()
      : Promise.resolve({ total: 0 }),
    promo.firstTopupOnly && scope === 'checkout'
      ? db
          .prepare("SELECT COUNT(*) AS total FROM checkout_orders WHERE buyer_id = ? AND kind = 'MARKET' AND status IN ('PROCESSING','PAID','SHIPPED','RECEIVED','COMPLETED')")
          .bind(profileId)
          .first<{ total: number }>()
      : Promise.resolve({ total: 0 }),
  ]);

  if (Number(userUsesRow?.total ?? 0) >= promo.maxUsesPerUser) {
    return { ok: false, reason: 'You have already used this promo code.' };
  }
  if (promo.firstTopupOnly && (Number(priorTopupRow?.total ?? 0) > 0 || Number(priorOrderRow?.total ?? 0) > 0)) {
    return {
      ok: false,
      reason: scope === 'checkout'
        ? 'This promo is only for your first order or top-up.'
        : 'This promo is only for your first credit top-up.',
    };
  }

  if (promo.rewardType === 'PRO_DAYS') {
    if (promo.rewardDays <= 0) {
      return { ok: false, reason: 'This promo has no trial days configured.' };
    }
    return { ok: true, bonusAmount: 0 };
  }

  const bonusAmount = computePromoBonus(amount, promo);
  if (bonusAmount <= 0) {
    return { ok: false, reason: 'No discount applies to this amount.' };
  }
  return { ok: true, bonusAmount };
}

async function grantProTrialDays(db: D1Database, profileId: string, days: number): Promise<void> {
  if (days <= 0) return;
  await db
    .prepare(
      `UPDATE profiles
       SET tier = 'pro',
           pro_billing_period = COALESCE(pro_billing_period, 'monthly'),
           pro_expires_at = datetime(max(COALESCE(pro_expires_at, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP), '+' || ? || ' days')
       WHERE id = ?`,
    )
    .bind(Math.round(days), profileId)
    .run();
}

export async function listAvailableTopupPromos(
  db: D1Database,
  input: { profileId: string; amount?: number },
): Promise<AvailableTopupPromo[]> {
  await ensurePromoSchema(db);
  const rows = await db
    .prepare(
      `SELECT * FROM credit_promo_codes
       WHERE active = 1 AND kind = 'EVENT'
       ORDER BY created_at DESC
       LIMIT 25`,
    )
    .all<Record<string, unknown>>();
  const promos: AvailableTopupPromo[] = [];
  const checkAmount = Math.max(0, Math.round(Number(input.amount ?? 0)));
  for (const row of rows.results ?? []) {
    const promo = mapPromoRow(row);
    const evalAmount = checkAmount > 0 ? checkAmount : promo.minAmount;
    const verdict = await checkPromoEligibility(db, promo, input.profileId, evalAmount, 'topup');
    if (!verdict.ok && (verdict.reason.includes('expired') || verdict.reason.includes('no longer active') || verdict.reason.includes('usage limit'))) {
      continue;
    }
    const potentialBonus =
      promo.rewardType === 'PRO_DAYS'
        ? 0
        : verdict.ok
          ? verdict.bonusAmount
          : computePromoBonus(Math.max(evalAmount, promo.minAmount), promo);
    promos.push({
      code: promo.code,
      title: promo.title,
      rewardType: promo.rewardType,
      rewardDays: promo.rewardDays,
      bonusPercent: promo.bonusPercent,
      maxBonus: promo.maxBonus,
      minAmount: promo.minAmount,
      firstTopupOnly: promo.firstTopupOnly,
      endsAt: promo.endsAt,
      eligible: verdict.ok,
      bonusAmount: potentialBonus,
      ...(verdict.ok ? {} : { reason: verdict.reason }),
    });
  }
  return promos;
}

export async function previewTopupPromo(
  db: D1Database,
  input: { profileId: string; amount: number; code?: string | null },
): Promise<PromoPreviewResult> {
  await ensurePromoSchema(db);
  const normalized = normalizePromoCode(input.code);

  if (normalized) {
    const row = await db
      .prepare('SELECT * FROM credit_promo_codes WHERE code = ?')
      .bind(normalized)
      .first<Record<string, unknown>>();
    if (!row) {
      return {
        eligible: false,
        code: normalized,
        title: null,
        kind: null,
        partnerName: null,
        bonusAmount: 0,
        minAmount: 0,
        reason: 'Promo code was not found.',
      };
    }
    const promo = mapPromoRow(row);
    const check = await checkPromoEligibility(db, promo, input.profileId, input.amount);
    if (!check.ok) {
      return {
        eligible: false,
        code: promo.code,
        title: promo.title,
        kind: promo.kind,
        partnerName: promo.partnerName,
        bonusAmount: 0,
        minAmount: promo.minAmount,
        reason: check.reason,
      };
    }
    return {
      eligible: true,
      code: promo.code,
      title: promo.title,
      kind: promo.kind,
      rewardType: promo.rewardType,
      rewardDays: promo.rewardDays,
      partnerName: promo.partnerName,
      bonusAmount: check.bonusAmount,
      minAmount: promo.minAmount,
    };
  }

  // No explicit code: check active auto-apply EVENT promos
  const { results } = await db
    .prepare("SELECT * FROM credit_promo_codes WHERE active = 1 AND auto_apply = 1 AND kind = 'EVENT' ORDER BY max_bonus DESC LIMIT 5")
    .all<Record<string, unknown>>();
  for (const row of results ?? []) {
    const promo = mapPromoRow(row);
    const check = await checkPromoEligibility(db, promo, input.profileId, input.amount);
    if (check.ok) {
      return {
        eligible: true,
        code: promo.code,
        title: promo.title,
        kind: promo.kind,
        partnerName: promo.partnerName,
        bonusAmount: check.bonusAmount,
        minAmount: promo.minAmount,
      };
    }
  }

  return {
    eligible: false,
    code: null,
    title: null,
    kind: null,
    partnerName: null,
    bonusAmount: 0,
    minAmount: 0,
  };
}

export async function applyTopupPromoOnFulfillment(
  db: D1Database,
  input: { orderId: string; profileId: string; amount: number; promoCode?: string | null },
): Promise<{ applied: boolean; code: string | null; bonusAmount: number; partnerCommission: number }> {
  await ensurePromoSchema(db);
  const existing = await db
    .prepare('SELECT id FROM credit_promo_redemptions WHERE order_id = ?')
    .bind(input.orderId)
    .first<{ id: string }>();
  if (existing) {
    return { applied: false, code: null, bonusAmount: 0, partnerCommission: 0 };
  }

  const normalized = normalizePromoCode(input.promoCode);
  let promo: CreditPromoRecord | null = null;
  if (normalized) {
    const row = await db
      .prepare('SELECT * FROM credit_promo_codes WHERE code = ?')
      .bind(normalized)
      .first<Record<string, unknown>>();
    if (row) promo = mapPromoRow(row);
  } else {
    const preview = await previewTopupPromo(db, { profileId: input.profileId, amount: input.amount });
    if (preview.eligible && preview.code) {
      const row = await db
        .prepare('SELECT * FROM credit_promo_codes WHERE code = ?')
        .bind(preview.code)
        .first<Record<string, unknown>>();
      if (row) promo = mapPromoRow(row);
    }
  }

  if (!promo) return { applied: false, code: null, bonusAmount: 0, partnerCommission: 0 };
  const check = await checkPromoEligibility(db, promo, input.profileId, input.amount);
  if (!check.ok) return { applied: false, code: null, bonusAmount: 0, partnerCommission: 0 };

  const bonusAmount = check.bonusAmount;
  const partnerCommission = computePartnerCommission(input.amount, promo);

  await db
    .prepare(
      `INSERT INTO credit_promo_redemptions (id, code, profile_id, order_id, bonus_amount, partner_profile_id, partner_commission)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      promo.code,
      input.profileId,
      input.orderId,
      bonusAmount,
      promo.partnerProfileId,
      partnerCommission,
    )
    .run();

  await db
    .prepare('UPDATE credit_promo_codes SET total_uses = total_uses + 1 WHERE code = ?')
    .bind(promo.code)
    .run();

  if (promo.rewardType === 'PRO_DAYS' && promo.rewardDays > 0) {
    await grantProTrialDays(db, input.profileId, promo.rewardDays);
  } else if (bonusAmount > 0) {
    await addCredits(db, {
      profileId: input.profileId,
      amount: bonusAmount,
      currency: 'IDR',
      kind: 'PROMO_BONUS',
      referenceId: input.orderId,
      description: promo.partnerName
        ? `Bonus (${promo.code} · ${promo.partnerName})`
        : `Promo bonus (${promo.code})`,
    });
  }

  if (promo.partnerProfileId && partnerCommission > 0) {
    await addCredits(db, {
      profileId: promo.partnerProfileId,
      amount: partnerCommission,
      currency: 'IDR',
      kind: 'PARTNER_COMMISSION',
      referenceId: input.orderId,
      description: `Partner referral commission (${promo.code})`,
    });
  }

  return { applied: true, code: promo.code, bonusAmount, partnerCommission };
}

export function computeCheckoutMarginBudget(input: {
  subtotal: number;
  buyerServiceFee: number;
  sellerServiceFee?: number;
}): number {
  const qrisFee = Math.ceil((Math.max(0, input.subtotal) * 0.7) / 100);
  const conservativeSellerFee = input.sellerServiceFee ?? Math.max(1000, Math.round((Math.max(0, input.subtotal) * 0.75) / 100));
  const totalFee = Math.max(0, input.buyerServiceFee) + Math.max(0, conservativeSellerFee);
  return Math.max(0, totalFee - qrisFee);
}

export async function previewCheckoutPromo(
  db: D1Database,
  input: { profileId: string; subtotal: number; buyerServiceFee: number; sellerServiceFee?: number; code?: string | null },
): Promise<PromoPreviewResult> {
  await ensurePromoSchema(db);
  const normalized = normalizePromoCode(input.code);
  if (!normalized) {
    return {
      eligible: false,
      code: null,
      title: null,
      kind: null,
      partnerName: null,
      bonusAmount: 0,
      minAmount: 0,
    };
  }
  const row = await db
    .prepare('SELECT * FROM credit_promo_codes WHERE code = ?')
    .bind(normalized)
    .first<Record<string, unknown>>();
  if (!row) {
    return {
      eligible: false,
      code: normalized,
      title: null,
      kind: null,
      partnerName: null,
      bonusAmount: 0,
      minAmount: 0,
      reason: 'Promo code was not found.',
    };
  }
  const promo = mapPromoRow(row);
  const check = await checkPromoEligibility(db, promo, input.profileId, input.subtotal, 'checkout');
  if (!check.ok) {
    return {
      eligible: false,
      code: promo.code,
      title: promo.title,
      kind: promo.kind,
      partnerName: promo.partnerName,
      bonusAmount: 0,
      minAmount: promo.minAmount,
      reason: check.reason,
    };
  }
  if (promo.rewardType === 'PRO_DAYS' && promo.rewardDays > 0) {
    return {
      eligible: true,
      code: promo.code,
      title: promo.title,
      kind: promo.kind,
      rewardType: promo.rewardType,
      rewardDays: promo.rewardDays,
      partnerName: promo.partnerName,
      bonusAmount: 0,
      minAmount: promo.minAmount,
    };
  }
  const marginBudget = computeCheckoutMarginBudget({
    subtotal: input.subtotal,
    buyerServiceFee: input.buyerServiceFee,
    sellerServiceFee: input.sellerServiceFee,
  });
  const partnerReserve = promo.partnerProfileId
    ? Math.min(computePartnerCommission(input.subtotal, promo), marginBudget)
    : 0;
  const maxSafeDiscount = Math.max(0, marginBudget - partnerReserve);
  const discountAmount = Math.min(Math.max(0, input.buyerServiceFee), check.bonusAmount, maxSafeDiscount);
  if (discountAmount <= 0 && partnerReserve <= 0) {
    return {
      eligible: false,
      code: promo.code,
      title: promo.title,
      kind: promo.kind,
      partnerName: promo.partnerName,
      bonusAmount: 0,
      minAmount: promo.minAmount,
      reason: 'No service fee discount applies to this order.',
    };
  }
  return {
    eligible: true,
    code: promo.code,
    title: promo.title,
    kind: promo.kind,
    rewardType: promo.rewardType,
    rewardDays: promo.rewardDays,
    partnerName: promo.partnerName,
    bonusAmount: discountAmount,
    minAmount: promo.minAmount,
  };
}

export async function applyCheckoutPromoOnFulfillment(
  db: D1Database,
  input: {
    orderId: string;
    profileId: string;
    subtotal: number;
    discountAmount: number;
    buyerServiceFee?: number;
    sellerServiceFee?: number;
    promoCode?: string | null;
  },
): Promise<{ applied: boolean; code: string | null; partnerCommission: number }> {
  await ensurePromoSchema(db);
  const normalized = normalizePromoCode(input.promoCode);
  if (!normalized) return { applied: false, code: null, partnerCommission: 0 };

  const existing = await db
    .prepare('SELECT id FROM credit_promo_redemptions WHERE order_id = ?')
    .bind(input.orderId)
    .first<{ id: string }>();
  if (existing) return { applied: false, code: null, partnerCommission: 0 };

  const row = await db
    .prepare('SELECT * FROM credit_promo_codes WHERE code = ?')
    .bind(normalized)
    .first<Record<string, unknown>>();
  if (!row) return { applied: false, code: null, partnerCommission: 0 };

  const promo = mapPromoRow(row);
  const rawCommission = computePartnerCommission(input.subtotal, promo);
  const marginBudget = input.buyerServiceFee !== undefined
    ? computeCheckoutMarginBudget({
        subtotal: input.subtotal,
        buyerServiceFee: input.buyerServiceFee,
        sellerServiceFee: input.sellerServiceFee,
      })
    : null;
  const appliedDiscount = Math.max(0, Math.round(input.discountAmount));
  const partnerCommission = marginBudget !== null
    ? Math.min(rawCommission, Math.max(0, marginBudget - appliedDiscount))
    : rawCommission;

  await db
    .prepare(
      `INSERT INTO credit_promo_redemptions (id, code, profile_id, order_id, bonus_amount, partner_profile_id, partner_commission)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      promo.code,
      input.profileId,
      input.orderId,
      Math.max(0, Math.round(input.discountAmount)),
      promo.partnerProfileId,
      partnerCommission,
    )
    .run();

  await db
    .prepare('UPDATE credit_promo_codes SET total_uses = total_uses + 1 WHERE code = ?')
    .bind(promo.code)
    .run();

  if (promo.rewardType === 'PRO_DAYS' && promo.rewardDays > 0) {
    await grantProTrialDays(db, input.profileId, promo.rewardDays);
  }

  if (promo.partnerProfileId && partnerCommission > 0) {
    await addCredits(db, {
      profileId: promo.partnerProfileId,
      amount: partnerCommission,
      currency: 'IDR',
      kind: 'PARTNER_COMMISSION',
      referenceId: input.orderId,
      description: `Partner referral commission (${promo.code})`,
    });
  }

  return { applied: true, code: promo.code, partnerCommission };
}
