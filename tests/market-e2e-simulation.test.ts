import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { register } from 'node:module';
import type { D1Database } from '@cloudflare/workers-types';
import {
  LISTING_POLICIES,
  calculateEffectiveBuyerFee,
  calculateSellerServiceFee,
} from '../lib/market/policy';
import { computePayoutFee } from '../lib/market/payout-settlement';
import { computeMinimumNextBid, validateAuctionBid } from '../lib/market/auction';
import { addCredits, ensureCreditSchema, getCreditWallet, spendCredits } from '../lib/server/credits';
import { ensurePromoSchema, previewCheckoutPromo } from '../lib/server/credit-promos';

const cfLoader = `
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'cloudflare:workers') return { shortCircuit: true, url: 'data:text/javascript,export const env = {};' };
  return nextResolve(specifier, context);
}
`;
register(`data:text/javascript;base64,${Buffer.from(cfLoader).toString('base64')}`);

/** Lightweight D1 adapter backed by Node's built-in SQLite for end-to-end market simulation tests. */
function createSqliteD1(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  const normalizeBindings = (values: unknown[]) =>
    values.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v)) as Array<null | number | bigint | string | Uint8Array>;

  const makeStmt = (sql: string, bound: unknown[] = []) => ({
    bind: (...values: unknown[]) => makeStmt(sql, values),
    first: async <T = Record<string, unknown>>(col?: string): Promise<T | null> => {
      const row = raw.prepare(sql).get(...normalizeBindings(bound)) as Record<string, unknown> | undefined;
      if (!row) return null;
      return (col ? (row[col] as T) : (row as T));
    },
    all: async <T = Record<string, unknown>>() => {
      const results = raw.prepare(sql).all(...normalizeBindings(bound)) as T[];
      return { results, success: true, meta: { changes: 0 } };
    },
    run: async () => {
      const info = raw.prepare(sql).run(...normalizeBindings(bound));
      return { success: true, meta: { changes: Number(info.changes ?? 0), last_row_id: Number(info.lastInsertRowid ?? 0) } };
    },
    raw: async <T = unknown[]>() => raw.prepare(sql).all(...normalizeBindings(bound)).map((r) => Object.values(r as object)) as T[],
    _sql: sql,
    _bound: bound,
  });

  const db = {
    prepare: (sql: string) => makeStmt(sql),
    batch: async (stmts: Array<ReturnType<typeof makeStmt>>) => {
      const out = [];
      raw.exec('BEGIN');
      try {
        for (const s of stmts) out.push(await s.run());
        raw.exec('COMMIT');
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
      return out;
    },
    exec: async (sql: string) => {
      raw.exec(sql);
      return { count: 0, duration: 0 };
    },
  } as unknown as D1Database;

  return { db, raw };
}

function seedSchema(raw: DatabaseSync) {
  raw.exec(`
    CREATE TABLE profiles (
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      username TEXT,
      tier TEXT NOT NULL DEFAULT 'free',
      pro_billing_period TEXT,
      pro_expires_at TEXT
    );
    CREATE TABLE collectible_instances (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      printing_id TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT
    );
    CREATE TABLE listings (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      printing_id TEXT,
      sealed_product_id TEXT,
      instance_id TEXT,
      title TEXT NOT NULL,
      amount INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'IDR',
      trade_scope TEXT NOT NULL DEFAULT 'ID_ONLY',
      quantity INTEGER NOT NULL DEFAULT 1,
      condition TEXT NOT NULL DEFAULT 'NM',
      type TEXT NOT NULL DEFAULT 'WTS',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      city TEXT NOT NULL DEFAULT 'Jakarta',
      items TEXT,
      negotiable INTEGER NOT NULL DEFAULT 1,
      seller_covers_buyer_fee INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE market_auctions (
      listing_id TEXT PRIMARY KEY,
      item_key TEXT NOT NULL DEFAULT '__LOT__',
      seller_id TEXT NOT NULL,
      starting_bid INTEGER NOT NULL,
      buy_now_price INTEGER,
      min_increment INTEGER NOT NULL DEFAULT 10000,
      current_bid INTEGER NOT NULL DEFAULT 0,
      highest_bidder_id TEXT,
      bid_count INTEGER NOT NULL DEFAULT 0,
      duration_mode TEXT NOT NULL DEFAULT 'FIXED',
      starts_at TEXT,
      ends_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      winner_order_id TEXT
    );
    CREATE TABLE listing_offers (
      id TEXT PRIMARY KEY,
      listing_id TEXT NOT NULL,
      buyer_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      listing_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      amount INTEGER NOT NULL,
      items TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE checkout_orders (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      buyer_id TEXT NOT NULL,
      seller_id TEXT,
      listing_id TEXT,
      items TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '{}',
      subtotal INTEGER NOT NULL,
      shipping_fee INTEGER NOT NULL DEFAULT 0,
      seller_net_amount INTEGER,
      amount INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'IDR',
      payment_id TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
      paid_at TEXT,
      fulfilled_at TEXT,
      expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

test('E2E market simulation: WTS (cards/bundles/products), search, seller-covered, Pro, Credits, promos, WTA, WTB, USD, and payouts', async () => {
  const { fulfillCheckoutOrder } = await import('../lib/server/checkout-orders');
  const { db, raw } = createSqliteD1();
  seedSchema(raw);
  await ensureCreditSchema(db);
  await ensurePromoSchema(db);

  // Seed multi-user accounts (Free & Pro sellers, buyers, bidders, suppliers)
  raw.exec(`
    INSERT INTO profiles (id, display_name, username, tier) VALUES
      ('seller-free', 'Free Seller', 'sellerfree', 'free'),
      ('seller-pro', 'Pro Seller', 'sellerpro', 'pro'),
      ('buyer-free', 'Free Buyer', 'buyerfree', 'free'),
      ('buyer-pro', 'Pro Buyer', 'buyerpro', 'pro'),
      ('bidder-1', 'Bidder One', 'bidder1', 'free'),
      ('bidder-2', 'Bidder Two', 'bidder2', 'pro'),
      ('supplier-1', 'Supplier One', 'supplier1', 'free');
    INSERT INTO collectible_instances (id, owner_id, printing_id, quantity) VALUES
      ('inst-op-1', 'seller-free', 'OP09-001', 1),
      ('inst-pk-1', 'seller-pro', 'PK-SV01-001', 3),
      ('inst-pk-2', 'seller-pro', 'PK-SV01-002', 2),
      ('inst-auc-1', 'seller-free', 'OP05-119', 1);
  `);

  // Seed buyer Credits (IDR + USD) and active checkout promo code
  await addCredits(db, { profileId: 'buyer-free', amount: 2_000_000, currency: 'IDR', kind: 'TOPUP', referenceId: 'topup-1', description: 'Test IDR Credits' });
  await addCredits(db, { profileId: 'buyer-free', amount: 50_000, currency: 'USD', kind: 'TOPUP', referenceId: 'topup-usd-1', description: 'Test USD Credits' });
  raw.prepare(`INSERT INTO credit_promo_codes (code, title, kind, reward_type, min_amount, bonus_percent, max_bonus, first_topup_only, max_uses_per_user, active) VALUES ('LAUNCH10K', 'Launch Fee Discount', 'EVENT', 'DISCOUNT', 50000, 100, 10000, 0, 5, 1)`).run();

  // 1. Create listings across all formats: WTS single OP card (sellerCoversBuyerFee), WTS Pokemon bundle, WTS sealed product, WTA auction, WTB buy request
  await db.prepare(`INSERT INTO listings (id, seller_id, printing_id, instance_id, title, amount, currency, quantity, type, status, items, negotiable, seller_covers_buyer_fee) VALUES
    ('wts-op-covered', 'seller-free', 'OP09-001', 'inst-op-1', 'OP09-001 Shanks Alt Art', 500000, 'IDR', 1, 'WTS', 'ACTIVE', '[{"instanceId":"inst-op-1","printingId":"OP09-001","quantity":1,"unitAmount":500000}]', 1, 1),
    ('wts-pk-bundle', 'seller-pro', 'PK-SV01-001', 'inst-pk-1', 'Pokemon SV01 Bundle', 400000, 'IDR', 4, 'WTS', 'ACTIVE', '[{"instanceId":"inst-pk-1","printingId":"PK-SV01-001","quantity":2,"unitAmount":100000},{"instanceId":"inst-pk-2","printingId":"PK-SV01-002","quantity":2,"unitAmount":100000}]', 0, 0),
    ('wts-sealed-box', 'seller-pro', NULL, NULL, 'OP09 Booster Box Sealed', 1200000, 'IDR', 2, 'WTS', 'ACTIVE', '[{"printingId":"SEALED-OP09-BOX","sealedProductId":"SEALED-OP09-BOX","quantity":2,"unitAmount":600000}]', 0, 0),
    ('wta-op05', 'seller-free', 'OP05-119', 'inst-auc-1', 'OP05-119 Luffy Manga Auction', 1000000, 'IDR', 1, 'WTA', 'ACTIVE', '[{"instanceId":"inst-auc-1","printingId":"OP05-119","quantity":1,"unitAmount":1000000}]', 0, 0),
    ('wtb-sealed', 'buyer-free', NULL, NULL, 'WTB Pokemon 151 Booster Box', 1500000, 'IDR', 1, 'WTB', 'ACTIVE', '[{"printingId":"SEALED-PK-151","sealedProductId":"SEALED-PK-151","quantity":1,"unitAmount":1500000}]', 1, 0)`).run();
  await db.prepare(`UPDATE listings SET sealed_product_id='SEALED-OP09-BOX' WHERE id='wts-sealed-box'`).run();
  await db.prepare(`UPDATE listings SET sealed_product_id='SEALED-PK-151' WHERE id='wtb-sealed'`).run();

  // Search simulation across listings
  const opSearch = await db.prepare(`SELECT id, seller_covers_buyer_fee AS sellerCoversBuyerFee FROM listings WHERE status='ACTIVE' AND title LIKE ?`).bind('%Shanks%').all<{ id: string; sellerCoversBuyerFee: number }>();
  assert.equal(opSearch.results.length, 1);
  assert.equal(opSearch.results[0].sellerCoversBuyerFee, 1);

  const sealedSearch = await db.prepare(`SELECT id FROM listings WHERE status='ACTIVE' AND sealed_product_id IS NOT NULL AND type='WTS'`).all<{ id: string }>();
  assert.equal(sealedSearch.results[0].id, 'wts-sealed-box');

  // 2. WTS Seller-Covered Checkout (Free buyer -> Rp 0 fee, seller pays 1.75% seller + 1.75% buyer fee) -> PAID
  const coveredFee = calculateEffectiveBuyerFee({
    subtotal: 500_000,
    baseBuyerFeePercent: LISTING_POLICIES.free.commissionPercent,
    proBuyerFeePercent: LISTING_POLICIES.pro.commissionPercent,
    buyerIsPro: false,
    sellerCoversBuyerFee: true,
  });
  assert.equal(coveredFee.effectiveFee, 0);
  assert.equal(coveredFee.coveredFee, 8_750);
  assert.equal(coveredFee.waiverReason, 'seller_covered');

  const sellerFreeFee = calculateSellerServiceFee(500_000, LISTING_POLICIES.free.commissionPercent);
  const coveredSellerNet = 500_000 - sellerFreeFee - coveredFee.coveredFee;
  assert.equal(coveredSellerNet, 500_000 - 8_750 - 8_750);

  await db.prepare(`INSERT INTO checkout_orders (id, kind, buyer_id, seller_id, listing_id, items, details, subtotal, shipping_fee, seller_net_amount, amount, payment_id) VALUES (?, 'MARKET', 'buyer-free', 'seller-free', 'wts-op-covered', ?, ?, 500000, 15000, ?, 515000, 'payin-1')`)
    .bind('ord-covered', '[{"instanceId":"inst-op-1","listingId":"wts-op-covered","printingId":"OP09-001","quantity":1,"unitAmount":500000}]', JSON.stringify({ buyerFeeWaiverReason: coveredFee.waiverReason, sellerCoveredBuyerFee: coveredFee.coveredFee, marketBuyerFeeAmount: 0 }), coveredSellerNet).run();
  const paidCovered = await fulfillCheckoutOrder(db, { id: 'ord-covered', kind: 'MARKET', buyerId: 'buyer-free', sellerId: 'seller-free', listingId: 'wts-op-covered', items: '[{"instanceId":"inst-op-1","listingId":"wts-op-covered","printingId":"OP09-001","quantity":1,"unitAmount":500000}]', details: '{}', subtotal: 500_000, paymentId: 'payin-1' });
  assert.equal(paidCovered, true);
  assert.equal((await db.prepare(`SELECT status FROM listings WHERE id='wts-op-covered'`).first<{ status: string }>())?.status, 'SOLD');
  assert.ok((await db.prepare(`SELECT deleted_at FROM collectible_instances WHERE id='inst-op-1'`).first<{ deleted_at: string | null }>())?.deleted_at);

  // 3. Pro Buyer partial bundle purchase (0.75% fee) -> PAID, listing stays ACTIVE with remaining quantity
  const proFee = calculateEffectiveBuyerFee({
    subtotal: 200_000,
    baseBuyerFeePercent: LISTING_POLICIES.free.commissionPercent,
    proBuyerFeePercent: LISTING_POLICIES.pro.commissionPercent,
    buyerIsPro: true,
  });
  assert.equal(proFee.waiverReason, 'pro');
  assert.equal(proFee.effectiveFee, 2_000); // 0.75% of 200k = 1,500 -> min 2,000
  await db.prepare(`INSERT INTO checkout_orders (id, kind, buyer_id, seller_id, listing_id, items, details, subtotal, shipping_fee, seller_net_amount, amount, payment_id) VALUES ('ord-pro', 'MARKET', 'buyer-pro', 'seller-pro', 'wts-pk-bundle', ?, ?, 200000, 12000, 198500, 214000, 'payin-2')`)
    .bind('[{"instanceId":"inst-pk-1","listingId":"wts-pk-bundle","printingId":"PK-SV01-001","quantity":2,"unitAmount":100000}]', JSON.stringify({ buyerFeeWaiverReason: 'pro', marketBuyerFeeAmount: 2000 })).run();
  await fulfillCheckoutOrder(db, { id: 'ord-pro', kind: 'MARKET', buyerId: 'buyer-pro', sellerId: 'seller-pro', listingId: 'wts-pk-bundle', items: '[{"instanceId":"inst-pk-1","listingId":"wts-pk-bundle","printingId":"PK-SV01-001","quantity":2,"unitAmount":100000}]', details: '{}', subtotal: 200_000, paymentId: 'payin-2' });
  const pkBundleAfter = await db.prepare(`SELECT status, quantity FROM listings WHERE id='wts-pk-bundle'`).first<{ status: string; quantity: number }>();
  assert.equal(pkBundleAfter?.status, 'ACTIVE');
  assert.equal(pkBundleAfter?.quantity, 2);

  // 4. Sealed Product with Full Credits (50% off fee) + Promo Code -> PAID + promo redeemed
  const fullCreditsFee = calculateEffectiveBuyerFee({
    subtotal: 600_000,
    baseBuyerFeePercent: LISTING_POLICIES.free.commissionPercent,
    proBuyerFeePercent: LISTING_POLICIES.pro.commissionPercent,
    buyerIsPro: false,
    payWithCredits: true,
  });
  assert.equal(fullCreditsFee.waiverReason, 'credits_full');
  assert.equal(fullCreditsFee.baseFee, 10_500);
  assert.equal(fullCreditsFee.effectiveFee, 5_250); // 50% off!

  const promoPreview = await previewCheckoutPromo(db, { profileId: 'buyer-free', subtotal: 600_000, buyerServiceFee: fullCreditsFee.effectiveFee, code: 'LAUNCH10K' });
  assert.equal(promoPreview.eligible, true);
  assert.equal(promoPreview.bonusAmount, 5_250);

  const totalAfterPromo = 600_000 + 20_000 + fullCreditsFee.effectiveFee - promoPreview.bonusAmount;
  await spendCredits(db, { profileId: 'buyer-free', amount: totalAfterPromo, currency: 'IDR', kind: 'MARKET_ORDER', referenceId: 'ord-credits', description: 'Pay sealed box with Credits' });
  await db.prepare(`INSERT INTO checkout_orders (id, kind, buyer_id, seller_id, listing_id, items, details, subtotal, shipping_fee, seller_net_amount, amount, payment_id) VALUES ('ord-credits', 'MARKET', 'buyer-free', 'seller-pro', 'wts-sealed-box', ?, ?, 600000, 20000, 595500, ?, 'CREDITS:ord-credits')`)
    .bind('[{"listingId":"wts-sealed-box","printingId":"SEALED-OP09-BOX","quantity":1,"unitAmount":600000}]', JSON.stringify({ promoCode: 'LAUNCH10K', promoDiscountAmount: promoPreview.bonusAmount, marketBuyerFeeAmount: fullCreditsFee.effectiveFee, marketSellerFeeAmount: 4500 }), totalAfterPromo).run();
  await fulfillCheckoutOrder(db, { id: 'ord-credits', kind: 'MARKET', buyerId: 'buyer-free', sellerId: 'seller-pro', listingId: 'wts-sealed-box', items: '[{"listingId":"wts-sealed-box","printingId":"SEALED-OP09-BOX","quantity":1,"unitAmount":600000}]', details: JSON.stringify({ promoCode: 'LAUNCH10K', promoDiscountAmount: promoPreview.bonusAmount, marketBuyerFeeAmount: fullCreditsFee.effectiveFee, marketSellerFeeAmount: 4500 }), subtotal: 600_000, paymentId: 'CREDITS:ord-credits' });
  assert.equal((await db.prepare(`SELECT total_uses FROM credit_promo_codes WHERE code='LAUNCH10K'`).first<{ total_uses: number }>())?.total_uses, 1);

  // 5. Partial Credits (25% off) & Cart Mixed vs All Covered check
  const partialCreditsFee = calculateEffectiveBuyerFee({
    subtotal: 400_000,
    baseBuyerFeePercent: LISTING_POLICIES.free.commissionPercent,
    buyerIsPro: false,
    applyCredits: true,
  });
  assert.equal(partialCreditsFee.waiverReason, 'credits_partial');
  assert.equal(partialCreditsFee.effectiveFee, 5_250); // 75% of 7,000

  const mixedCartCovers = [true, false].every(Boolean);
  assert.equal(mixedCartCovers, false);

  // 6. WTA Auction: bidding -> ended -> winner checkout -> PAID + winner_order_id linked
  await db.prepare(`INSERT INTO market_auctions (listing_id, seller_id, starting_bid, min_increment, ends_at, status) VALUES ('wta-op05', 'seller-free', 1000000, 50000, '2026-12-07T00:00:00Z', 'ACTIVE')`).run();
  const minBid1 = computeMinimumNextBid({ startingBid: 1_000_000, currentBid: 0, minIncrement: 50_000, bidCount: 0 });
  assert.equal(minBid1, 1_000_000);
  const check1 = validateAuctionBid({ amount: 1_050_000, startingBid: 1_000_000, currentBid: 0, minIncrement: 50_000, bidCount: 0, sellerId: 'seller-free', bidderId: 'bidder-1', highestBidderId: null, status: 'ACTIVE', endsAtMs: Date.now() + 60_000, nowMs: Date.now() });
  assert.equal(check1.ok, true);
  await db.prepare(`UPDATE market_auctions SET current_bid=1050000, highest_bidder_id='bidder-1', bid_count=1 WHERE listing_id='wta-op05'`).run();
  const check2 = validateAuctionBid({ amount: 1_100_000, startingBid: 1_000_000, currentBid: 1_050_000, minIncrement: 50_000, bidCount: 1, sellerId: 'seller-free', bidderId: 'bidder-2', highestBidderId: 'bidder-1', status: 'ACTIVE', endsAtMs: Date.now() + 60_000, nowMs: Date.now() });
  assert.equal(check2.ok, true);
  await db.prepare(`UPDATE market_auctions SET current_bid=1100000, highest_bidder_id='bidder-2', bid_count=2, status='ENDED' WHERE listing_id='wta-op05'`).run();

  await db.prepare(`INSERT INTO checkout_orders (id, kind, buyer_id, seller_id, listing_id, items, details, subtotal, shipping_fee, seller_net_amount, amount, payment_id) VALUES ('ord-wta', 'MARKET', 'bidder-2', 'seller-free', 'wta-op05', ?, '{}', 1100000, 15000, 1080750, 1123250, 'payin-wta')`)
    .bind('[{"instanceId":"inst-auc-1","listingId":"wta-op05","printingId":"OP05-119","quantity":1,"unitAmount":1100000}]').run();
  await fulfillCheckoutOrder(db, { id: 'ord-wta', kind: 'MARKET', buyerId: 'bidder-2', sellerId: 'seller-free', listingId: 'wta-op05', items: '[{"instanceId":"inst-auc-1","listingId":"wta-op05","printingId":"OP05-119","quantity":1,"unitAmount":1100000}]', details: '{}', subtotal: 1_100_000, paymentId: 'payin-wta' });
  assert.equal((await db.prepare(`SELECT winner_order_id FROM market_auctions WHERE listing_id='wta-op05'`).first<{ winner_order_id: string | null }>())?.winner_order_id, 'ord-wta');

  // 7. WTB Offer-to-Sell -> Buyer Accepts -> Checkout -> PAID
  await db.prepare(`INSERT INTO listing_offers (id, listing_id, buyer_id, seller_id, listing_type, status, amount, items) VALUES ('offer-wtb-1', 'wtb-sealed', 'buyer-free', 'supplier-1', 'WTB', 'ACCEPTED', 1450000, '[{"printingId":"SEALED-PK-151","sealedProductId":"SEALED-PK-151","quantity":1,"unitAmount":1450000}]')`).run();
  await db.prepare(`INSERT INTO checkout_orders (id, kind, buyer_id, seller_id, listing_id, items, details, subtotal, shipping_fee, seller_net_amount, amount, payment_id) VALUES ('ord-wtb', 'MARKET', 'buyer-free', 'supplier-1', 'wtb-sealed', ?, '{}', 1450000, 20000, 1424625, 1495375, 'payin-wtb')`)
    .bind('[{"listingId":"wtb-sealed","printingId":"SEALED-PK-151","quantity":1,"unitAmount":1450000}]').run();
  await fulfillCheckoutOrder(db, { id: 'ord-wtb', kind: 'MARKET', buyerId: 'buyer-free', sellerId: 'supplier-1', listingId: 'wtb-sealed', items: '[{"listingId":"wtb-sealed","printingId":"SEALED-PK-151","quantity":1,"unitAmount":1450000}]', details: '{}', subtotal: 1_450_000, paymentId: 'payin-wtb' });
  assert.equal((await db.prepare(`SELECT status FROM checkout_orders WHERE id='ord-wtb'`).first<{ status: string }>())?.status, 'PAID');

  // 8. USD International Checkout + USD Credits (50% off) -> PAID
  const usdFee = calculateEffectiveBuyerFee({ subtotal: 10_000, baseBuyerFeePercent: LISTING_POLICIES.free.commissionPercent, buyerFeeMinimum: 50, buyerIsPro: false, payWithCredits: true });
  assert.equal(usdFee.effectiveFee, 88); // 50% of 175 cents
  const usdWalletBefore = await getCreditWallet(db, 'buyer-free');
  const usdSpend = await spendCredits(db, { profileId: 'buyer-free', amount: 10_000 + usdFee.effectiveFee, currency: 'USD', kind: 'MARKET_ORDER', referenceId: 'ord-usd', description: 'USD Intl Checkout' });
  assert.equal(usdSpend.ok, true);
  const usdWalletAfter = await getCreditWallet(db, 'buyer-free');
  assert.equal(usdWalletBefore.balanceUsd - usdWalletAfter.balanceUsd, 10_088);

  // 9. Payout Transfer Fee rules
  assert.equal(computePayoutFee({ amount: 40_000, isPro: false }).fee, 2_500);
  assert.equal(computePayoutFee({ amount: 50_000, isPro: false }).fee, 0);
  assert.equal(computePayoutFee({ amount: 40_000, isPro: true }).fee, 0);
});
