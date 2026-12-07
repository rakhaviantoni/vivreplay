import type { D1Database } from '@cloudflare/workers-types';

export type AccountTier = 'free' | 'pro';

export interface ListingTierPolicy {
  tier: AccountTier;
  durationDays: number;
  maxActiveListings: number;
  maxListingCopies: number;
  maxCopiesPerCard: number;
  maxCardTypes: number;
  maxProductStock: number;
  canAutoRenew: boolean;
  commissionPercent: number;
}

export interface MarketPolicies extends Record<AccountTier, ListingTierPolicy> {
  proAnnual: ListingTierPolicy;
  buyerFeeMinimum: number;
  sellerFeeMinimum: number;
  shippingVoucherMinSubtotal: number;
}

export const MARKET_BUYER_FEE_MINIMUM = 2_000;
export const MARKET_SELLER_FEE_MINIMUM = 1_000;

export const LISTING_POLICIES: MarketPolicies = {
  free: {
    tier: 'free',
    durationDays: 7,
    maxActiveListings: 10,
    maxListingCopies: 51,
    maxCopiesPerCard: 4,
    maxCardTypes: 51,
    maxProductStock: 10,
    canAutoRenew: false,
    commissionPercent: 1.75,
  },
  pro: {
    tier: 'pro',
    durationDays: 30,
    maxActiveListings: 500,
    maxListingCopies: 75,
    maxCopiesPerCard: 10,
    maxCardTypes: 75,
    maxProductStock: 50,
    canAutoRenew: true,
    commissionPercent: 0.75,
  },
  proAnnual: {
    tier: 'pro',
    durationDays: 30,
    maxActiveListings: 1000,
    maxListingCopies: 100,
    maxCopiesPerCard: 20,
    maxCardTypes: 100,
    maxProductStock: 99,
    canAutoRenew: true,
    commissionPercent: 0.75,
  },
  buyerFeeMinimum: MARKET_BUYER_FEE_MINIMUM,
  sellerFeeMinimum: MARKET_SELLER_FEE_MINIMUM,
  shippingVoucherMinSubtotal: 500_000,
};

function positiveLimit(value:unknown,fallback:number,max:number){
  return Math.min(max,Math.max(1,Number(value)||fallback));
}

export const MARKET_BUYER_FEE_PERCENT = LISTING_POLICIES.free.commissionPercent;
export const MARKET_PRO_BUYER_FEE_PERCENT = LISTING_POLICIES.pro.commissionPercent;
export const MARKET_BUYER_FEE_CAP_BANDS = [
  { maxSubtotal: 5_000_000, cap: 75_000 },
  { maxSubtotal: 10_000_000, cap: 150_000 },
  { maxSubtotal: 20_000_000, cap: 300_000 },
  { maxSubtotal: 50_000_000, cap: 500_000 },
  { maxSubtotal: 100_000_000, cap: 750_000 },
  { maxSubtotal: 250_000_000, cap: 1_000_000 },
  { maxSubtotal: Number.POSITIVE_INFINITY, cap: 1_500_000 },
] as const;
export const MARKET_BUYER_FEE_CAP = MARKET_BUYER_FEE_CAP_BANDS.at(-1)!.cap;
export const MARKET_PRO_SHIPPING_VOUCHERS_PER_MONTH = 2;
export const MARKET_PRO_SHIPPING_VOUCHERS_PER_YEAR = MARKET_PRO_SHIPPING_VOUCHERS_PER_MONTH * 12;
export const MARKET_PRO_SHIPPING_VOUCHER_MIN_SUBTOTAL = 500_000;
export const MARKET_PRO_SHIPPING_VOUCHER_SHARE = 0.5;
export const MARKET_PRO_SHIPPING_VOUCHER_CAP = 5_000;
export const MARKET_FREE_SOCIAL_POSTS_PER_WEEK = 5;
export const MARKET_PRO_MONTHLY_SOCIAL_POSTS_PER_WEEK = 25;
export const MARKET_FREE_MAX_ACTIVE_AUCTIONS = 2;
export const MARKET_PRO_MONTHLY_MAX_ACTIVE_AUCTIONS = 25;
export const MARKET_FREE_AUCTION_SCHEDULE_DAYS = 1;
export const MARKET_PRO_MONTHLY_AUCTION_SCHEDULE_DAYS = 14;
export const MARKET_PRO_ANNUAL_AUCTION_SCHEDULE_DAYS = 30;

export function getMarketBuyerFeeCap(subtotal: number): number {
  const safeSubtotal = Math.max(0, subtotal);
  return MARKET_BUYER_FEE_CAP_BANDS.find(band => safeSubtotal <= band.maxSubtotal)?.cap ?? MARKET_BUYER_FEE_CAP;
}

export function calculateBuyerServiceFee(subtotal: number, percent: number, minimum = MARKET_BUYER_FEE_MINIMUM): number {
  const safeSubtotal = Math.max(0, subtotal);
  if (!safeSubtotal) return 0;
  return Math.min(Math.max(Math.round(safeSubtotal * Math.max(0, percent) / 100), Math.max(0, minimum)), getMarketBuyerFeeCap(safeSubtotal));
}

export type BuyerFeeWaiverReason = 'pro' | 'credits_full' | 'credits_partial' | 'seller_covered' | null;

export function calculateEffectiveBuyerFee(input: {
  subtotal: number;
  baseBuyerFeePercent: number;
  proBuyerFeePercent?: number;
  buyerFeeMinimum?: number;
  buyerIsPro?: boolean;
  payWithCredits?: boolean;
  applyCredits?: boolean;
  sellerCoversBuyerFee?: boolean;
}): {
  baseFee: number;
  effectiveFee: number;
  coveredFee: number;
  waiverReason: BuyerFeeWaiverReason;
} {
  const min = input.buyerFeeMinimum ?? MARKET_BUYER_FEE_MINIMUM;
  const baseFee = calculateBuyerServiceFee(input.subtotal, input.baseBuyerFeePercent, min);
  if (baseFee <= 0) return { baseFee: 0, effectiveFee: 0, coveredFee: 0, waiverReason: null };
  const proFee = input.proBuyerFeePercent !== undefined
    ? calculateBuyerServiceFee(input.subtotal, input.proBuyerFeePercent, min)
    : baseFee;
  if (input.sellerCoversBuyerFee) {
    return {
      baseFee,
      effectiveFee: 0,
      coveredFee: input.buyerIsPro ? proFee : baseFee,
      waiverReason: 'seller_covered',
    };
  }
  const creditsFullFee = Math.round(baseFee * 0.5);
  const creditsPartialFee = Math.round(baseFee * 0.75);
  if (input.buyerIsPro && (!input.payWithCredits || proFee <= creditsFullFee)) {
    return { baseFee, effectiveFee: proFee, coveredFee: 0, waiverReason: 'pro' };
  }
  if (input.payWithCredits) {
    return { baseFee, effectiveFee: creditsFullFee, coveredFee: 0, waiverReason: 'credits_full' };
  }
  if (input.applyCredits) {
    return { baseFee, effectiveFee: creditsPartialFee, coveredFee: 0, waiverReason: 'credits_partial' };
  }
  return { baseFee, effectiveFee: baseFee, coveredFee: 0, waiverReason: null };
}

export function calculateSellerServiceFee(subtotal: number, percent: number, minimum = MARKET_SELLER_FEE_MINIMUM): number {
  const safeSubtotal = Math.max(0, subtotal);
  if (!safeSubtotal) return 0;
  return Math.min(safeSubtotal, Math.max(Math.round(safeSubtotal * Math.max(0, percent) / 100), Math.max(0, minimum)));
}

export function parseMarketPolicies(rawJson: string | null | undefined): MarketPolicies {
  if (!rawJson) return LISTING_POLICIES;
  try {
    const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    return {
      free: {
        tier: 'free',
        durationDays: Math.max(1, Number(parsed.free?.durationDays) || LISTING_POLICIES.free.durationDays),
        maxActiveListings: Math.max(1, Number(parsed.free?.maxActiveListings) || LISTING_POLICIES.free.maxActiveListings),
        maxListingCopies: positiveLimit(parsed.free?.maxListingCopies,LISTING_POLICIES.free.maxListingCopies,100),
        maxCopiesPerCard: positiveLimit(parsed.free?.maxCopiesPerCard,LISTING_POLICIES.free.maxCopiesPerCard,20),
        maxCardTypes: positiveLimit(parsed.free?.maxCardTypes,LISTING_POLICIES.free.maxCardTypes,100),
        maxProductStock: positiveLimit(parsed.free?.maxProductStock,LISTING_POLICIES.free.maxProductStock,99),
        canAutoRenew: Boolean(parsed.free?.canAutoRenew),
        commissionPercent: Number.isFinite(Number(parsed.free?.commissionPercent)) ? Math.max(0, Number(parsed.free.commissionPercent)) : LISTING_POLICIES.free.commissionPercent,
      },
      pro: {
        tier: 'pro',
        durationDays: Math.max(1, Number(parsed.pro?.durationDays) || LISTING_POLICIES.pro.durationDays),
        maxActiveListings: Math.max(1, Number(parsed.pro?.maxActiveListings) || LISTING_POLICIES.pro.maxActiveListings),
        maxListingCopies: positiveLimit(parsed.pro?.maxListingCopies,LISTING_POLICIES.pro.maxListingCopies,100),
        maxCopiesPerCard: positiveLimit(parsed.pro?.maxCopiesPerCard,LISTING_POLICIES.pro.maxCopiesPerCard,20),
        maxCardTypes: positiveLimit(parsed.pro?.maxCardTypes,LISTING_POLICIES.pro.maxCardTypes,100),
        maxProductStock: positiveLimit(parsed.pro?.maxProductStock,LISTING_POLICIES.pro.maxProductStock,99),
        canAutoRenew: parsed.pro?.canAutoRenew !== false,
        commissionPercent: Number.isFinite(Number(parsed.pro?.commissionPercent)) ? Math.max(0, Number(parsed.pro.commissionPercent)) : LISTING_POLICIES.pro.commissionPercent,
      },
      proAnnual: {
        tier: 'pro',
        durationDays: Math.max(1, Number(parsed.proAnnual?.durationDays) || LISTING_POLICIES.proAnnual.durationDays),
        maxActiveListings: Math.max(1, Number(parsed.proAnnual?.maxActiveListings) || LISTING_POLICIES.proAnnual.maxActiveListings),
        maxListingCopies: positiveLimit(parsed.proAnnual?.maxListingCopies,LISTING_POLICIES.proAnnual.maxListingCopies,100),
        maxCopiesPerCard: positiveLimit(parsed.proAnnual?.maxCopiesPerCard,LISTING_POLICIES.proAnnual.maxCopiesPerCard,20),
        maxCardTypes: positiveLimit(parsed.proAnnual?.maxCardTypes,LISTING_POLICIES.proAnnual.maxCardTypes,100),
        maxProductStock: positiveLimit(parsed.proAnnual?.maxProductStock,LISTING_POLICIES.proAnnual.maxProductStock,99),
        canAutoRenew: parsed.proAnnual?.canAutoRenew !== false,
        commissionPercent: Number.isFinite(Number(parsed.proAnnual?.commissionPercent)) ? Math.max(0, Number(parsed.proAnnual.commissionPercent)) : LISTING_POLICIES.proAnnual.commissionPercent,
      },
      buyerFeeMinimum: Number.isSafeInteger(parsed.buyerFeeMinimum) ? Math.max(0, Math.min(100_000, parsed.buyerFeeMinimum)) : LISTING_POLICIES.buyerFeeMinimum,
      sellerFeeMinimum: Number.isSafeInteger(parsed.sellerFeeMinimum) ? Math.max(0, Math.min(100_000, parsed.sellerFeeMinimum)) : LISTING_POLICIES.sellerFeeMinimum,
      shippingVoucherMinSubtotal: Number.isSafeInteger(parsed.shippingVoucherMinSubtotal) ? Math.max(0, Math.min(100_000_000, parsed.shippingVoucherMinSubtotal)) : LISTING_POLICIES.shippingVoucherMinSubtotal,
    };
  } catch {
    return LISTING_POLICIES;
  }
}

export async function fetchMarketPolicies(db: D1Database | null | undefined): Promise<MarketPolicies> {
  try {
    if (!db) return LISTING_POLICIES;
    const row = await db.prepare("SELECT value FROM app_settings WHERE key='market_policy'").first<{ value: string }>();
    return parseMarketPolicies(row?.value);
  } catch {
    return LISTING_POLICIES;
  }
}

export async function getDynamicListingPolicy(tier: string | null | undefined, db: D1Database | null | undefined, billingPeriod: string | null | undefined = 'monthly'): Promise<ListingTierPolicy> {
  const policies = await fetchMarketPolicies(db);
  const normalized = (tier ?? '').trim().toLowerCase();
  if (normalized === 'pro') return billingPeriod === 'yearly' ? policies.proAnnual : policies.pro;
  return policies.free;
}

export function getListingPolicy(tier?: string | null, billingPeriod?: string | null): ListingTierPolicy {
  const normalized = (tier ?? '').trim().toLowerCase();
  if (normalized === 'pro') return billingPeriod === 'yearly' ? LISTING_POLICIES.proAnnual : LISTING_POLICIES.pro;
  return LISTING_POLICIES.free;
}

export function computeListingExpiration(durationDays: number, fromDate = new Date()): string {
  const expires = new Date(fromDate.getTime() + durationDays * 24 * 60 * 60 * 1000);
  return expires.toISOString().replace('T', ' ').substring(0, 19);
}

export function isListingExpired(expiresAt?: string | null): boolean {
  if (!expiresAt) return false;
  const iso = expiresAt.includes('T') ? expiresAt : `${expiresAt.replace(' ', 'T')}Z`;
  const time = new Date(iso).getTime();
  return !Number.isNaN(time) && Date.now() > time;
}

export function getDaysUntilExpiration(expiresAt?: string | null): number | null {
  if (!expiresAt) return null;
  const iso = expiresAt.includes('T') ? expiresAt : `${expiresAt.replace(' ', 'T')}Z`;
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return null;
  const diffMs = time - Date.now();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}
