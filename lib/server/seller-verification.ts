import type { D1Database } from '@cloudflare/workers-types';

export function normalizeVerificationName(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[.,/\\_-]+/g, ' ')
    .replace(/^(BPK|BAPAK|IBU|SDR|TN|NY|MR|MRS|MS)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sellerVerifiedSql(userIdExpr: string): string {
  return `(
    EXISTS(SELECT 1 FROM seller_social_connections sc WHERE sc.seller_id = ${userIdExpr})
    OR EXISTS(SELECT 1 FROM seller_payout_accounts spa WHERE spa.owner_id = ${userIdExpr} AND spa.bank_verified = 1)
    OR EXISTS(SELECT 1 FROM profiles vp WHERE vp.id = ${userIdExpr} AND vp.bank_verified_at IS NOT NULL)
    OR EXISTS(SELECT 1 FROM market_partner_requests mpr WHERE mpr.profile_id = ${userIdExpr} AND mpr.status = 'APPROVED')
    OR (
      SELECT COUNT(*) FROM checkout_orders co
      WHERE co.seller_id = ${userIdExpr}
        AND co.kind = 'MARKET'
        AND co.status IN ('RECEIVED', 'COMPLETED', 'FULFILLED')
        AND NOT EXISTS(SELECT 1 FROM market_disputes md WHERE md.order_id = co.id AND md.status != 'RESOLVED')
    ) >= 5
  )`;
}

export async function getSellerVerificationSummary(database: D1Database, userId: string): Promise<{
  verified: boolean;
  reasons: { social: boolean; bank: boolean; partner: boolean; trackRecord: boolean };
  completedSales: number;
}> {
  const row = await database
    .prepare(
      `SELECT
        EXISTS(SELECT 1 FROM seller_social_connections sc WHERE sc.seller_id = ?) AS social,
        (
          EXISTS(SELECT 1 FROM seller_payout_accounts spa WHERE spa.owner_id = ? AND spa.bank_verified = 1)
          OR EXISTS(SELECT 1 FROM profiles vp WHERE vp.id = ? AND vp.bank_verified_at IS NOT NULL)
        ) AS bank,
        EXISTS(SELECT 1 FROM market_partner_requests mpr WHERE mpr.profile_id = ? AND mpr.status = 'APPROVED') AS partner,
        (
          SELECT COUNT(*) FROM checkout_orders co
          WHERE co.seller_id = ?
            AND co.kind = 'MARKET'
            AND co.status IN ('RECEIVED', 'COMPLETED', 'FULFILLED')
            AND NOT EXISTS(SELECT 1 FROM market_disputes md WHERE md.order_id = co.id AND md.status != 'RESOLVED')
        ) AS completedSales`,
    )
    .bind(userId, userId, userId, userId, userId)
    .first<{ social: number; bank: number; partner: number; completedSales: number }>()
    .catch(() => null);

  const social = Boolean(row?.social);
  const bank = Boolean(row?.bank);
  const partner = Boolean(row?.partner);
  const completedSales = Number(row?.completedSales ?? 0);
  const trackRecord = completedSales >= 5;
  return {
    verified: social || bank || partner || trackRecord,
    reasons: { social, bank, partner, trackRecord },
    completedSales,
  };
}
