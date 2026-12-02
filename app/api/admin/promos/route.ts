import {z} from 'zod';
import {db,errorResponse,guard,HttpError} from '@/lib/server/store';
import {isCurrentUserAdmin} from '@/lib/server/admin-auth';
import {ensurePromoSchema,normalizePromoCode} from '@/lib/server/credit-promos';

const upsertSchema=z.object({
  code:z.string().trim().min(2).max(32),
  title:z.string().trim().min(2).max(120),
  kind:z.enum(['EVENT','PARTNER']).default('EVENT'),
  rewardType:z.enum(['DISCOUNT','PRO_DAYS']).default('DISCOUNT'),
  rewardDays:z.number().int().min(0).max(90).default(0),
  partnerUsername:z.string().trim().max(64).optional().nullable(),
  partnerName:z.string().trim().max(120).optional().nullable(),
  minAmount:z.number().int().min(10_000).max(10_000_000).default(100_000),
  bonusPercent:z.number().min(0).max(50).default(5),
  maxBonus:z.number().int().min(0).max(1_000_000).default(10_000),
  partnerBounty:z.number().int().min(0).max(500_000).default(0),
  partnerPercent:z.number().min(0).max(20).default(0),
  partnerMaxBounty:z.number().int().min(0).max(1_000_000).default(10_000),
  firstTopupOnly:z.boolean().default(true),
  autoApply:z.boolean().default(false),
  maxUsesPerUser:z.number().int().min(1).max(50).default(1),
  maxTotalUses:z.number().int().min(1).max(1_000_000).nullable().optional(),
  startsAt:z.string().trim().nullable().optional(),
  endsAt:z.string().trim().nullable().optional(),
  active:z.boolean().default(true),
});

export async function GET(){
  if(!await isCurrentUserAdmin())return Response.json({error:'Admin access is required.'},{status:403});
  try{
    const database=db();
    await ensurePromoSchema(database);
    const {results}=await database.prepare(`
      SELECT c.*, p.username AS partnerUsername,
        COALESCE((SELECT SUM(r.bonus_amount) FROM credit_promo_redemptions r WHERE r.code = c.code), 0) AS totalBonusPaid,
        COALESCE((SELECT SUM(r.partner_commission) FROM credit_promo_redemptions r WHERE r.code = c.code), 0) AS totalCommissionPaid
      FROM credit_promo_codes c
      LEFT JOIN profiles p ON p.id = c.partner_profile_id
      ORDER BY c.active DESC, c.created_at DESC
      LIMIT 100
    `).all<Record<string,unknown>>();
    return Response.json({promos:results??[]},{headers:{'Cache-Control':'private, no-store'}});
  }catch(error){
    return errorResponse(error);
  }
}

export async function POST(request:Request){
  try{
    guard(request);
    if(!await isCurrentUserAdmin())throw new HttpError(403,'Admin access is required.');
    const input=upsertSchema.parse(await request.json());
    const code=normalizePromoCode(input.code);
    if(code.length<2)throw new HttpError(400,'Enter a valid promo code (letters, numbers, - or _).');
    const database=db();
    await ensurePromoSchema(database);

    let partnerProfileId:string|null=null;
    if(input.partnerUsername?.trim()){
      const cleanUser=input.partnerUsername.trim().replace(/^@/,'').toLowerCase();
      const profileRow=await database.prepare('SELECT id FROM profiles WHERE LOWER(username)=? LIMIT 1').bind(cleanUser).first<{id:string}>();
      if(!profileRow)throw new HttpError(404,`Partner user "@${cleanUser}" was not found.`);
      partnerProfileId=profileRow.id;
    }

    await database.prepare(`
      INSERT INTO credit_promo_codes (
        code, title, kind, reward_type, reward_days, partner_profile_id, partner_name,
        min_amount, bonus_percent, max_bonus,
        partner_bounty, partner_percent, partner_max_bounty,
        first_topup_only, auto_apply, max_uses_per_user, max_total_uses,
        starts_at, ends_at, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(code) DO UPDATE SET
        title=excluded.title,
        kind=excluded.kind,
        reward_type=excluded.reward_type,
        reward_days=excluded.reward_days,
        partner_profile_id=excluded.partner_profile_id,
        partner_name=excluded.partner_name,
        min_amount=excluded.min_amount,
        bonus_percent=excluded.bonus_percent,
        max_bonus=excluded.max_bonus,
        partner_bounty=excluded.partner_bounty,
        partner_percent=excluded.partner_percent,
        partner_max_bounty=excluded.partner_max_bounty,
        first_topup_only=excluded.first_topup_only,
        auto_apply=excluded.auto_apply,
        max_uses_per_user=excluded.max_uses_per_user,
        max_total_uses=excluded.max_total_uses,
        starts_at=excluded.starts_at,
        ends_at=excluded.ends_at,
        active=excluded.active
    `).bind(
      code,
      input.title,
      input.kind,
      input.rewardType,
      input.rewardType==='PRO_DAYS'?input.rewardDays:0,
      partnerProfileId,
      input.partnerName?.trim()||null,
      input.minAmount,
      input.bonusPercent,
      input.maxBonus,
      input.partnerBounty,
      input.partnerPercent,
      input.partnerMaxBounty,
      input.firstTopupOnly?1:0,
      input.autoApply&&input.kind==='EVENT'?1:0,
      input.maxUsesPerUser,
      input.maxTotalUses??null,
      input.startsAt?.trim()||null,
      input.endsAt?.trim()||null,
      input.active?1:0,
    ).run();

    return Response.json({ok:true,code},{status:201});
  }catch(error){
    return errorResponse(error);
  }
}

export async function PATCH(request:Request){
  try{
    guard(request);
    if(!await isCurrentUserAdmin())throw new HttpError(403,'Admin access is required.');
    const body=z.object({code:z.string().trim().min(2).max(32),active:z.boolean()}).parse(await request.json());
    const database=db();
    await ensurePromoSchema(database);
    await database.prepare('UPDATE credit_promo_codes SET active=? WHERE code=?').bind(body.active?1:0,normalizePromoCode(body.code)).run();
    return Response.json({ok:true});
  }catch(error){
    return errorResponse(error);
  }
}
