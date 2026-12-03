import {z} from 'zod';
import {db,errorResponse,guard,HttpError,user} from '@/lib/server/store';
import {fetchMarketPolicies} from '@/lib/market/policy';
import {splitSellerEarnings,type SellerSettlementOrder} from '@/lib/market/payout-settlement';
import {emailPayoutRequest} from '@/lib/server/admin-notifications';
import {notifyAdminsPush} from '@/lib/server/admin-push';
import {decryptBankDetails} from '@/lib/server/payout-accounts';
import {createXenithPayout,getXenithMerchantBalance,getXenithMode,hasXenithPaymentConfig,XenithApiError} from '@/lib/server/xenith';

const requestSchema=z.object({bankAccountId:z.string().uuid(),amount:z.number().int().min(1000).max(100000000000)});
async function balances(ownerId:string,commissionPercent:number,sellerFeeMinimum:number){
  const d=db();
  const sellerEarning=`COALESCE(seller_net_amount,subtotal-MIN(subtotal,MAX(ROUND(subtotal*?/100.0),?)))+CASE WHEN json_extract(details,'$.shippingMethod')='manual' THEN MAX(0,shipping_fee-COALESCE(json_extract(details,'$.marketProShippingDiscount'),0)-COALESCE(json_extract(details,'$.marketDisputeResolution.shippingRefund'),0)) ELSE 0 END`;
  const rows=(await d.prepare(`SELECT ${sellerEarning} AS amount,paid_at AS paidAt,created_at AS createdAt,details
    FROM checkout_orders
    WHERE seller_id=? AND kind='MARKET' AND currency='IDR' AND status IN ('RECEIVED','COMPLETED')
      AND NOT EXISTS (SELECT 1 FROM market_disputes md WHERE md.order_id=checkout_orders.id AND md.status IN ('OPEN','UNDER_REVIEW'))`).bind(commissionPercent,sellerFeeMinimum,ownerId).all<SellerSettlementOrder>()).results;
  const earnings=splitSellerEarnings(rows);
  const reserved=await d.prepare("SELECT COALESCE(SUM(amount),0) AS total FROM seller_payout_requests WHERE seller_id=? AND status IN ('REQUESTED','PROCESSING','PAID')").bind(ownerId).first<{total:number}>();
  const requests=(await d.prepare(`SELECT id,amount,currency,status,transaction_reference AS transactionReference,failure_reason AS failureReason,created_at AS createdAt,updated_at AS updatedAt
    FROM seller_payout_requests WHERE seller_id=? ORDER BY created_at DESC LIMIT 50`).bind(ownerId).all()).results;
  const reservedAmount=Number(reserved?.total??0);
  const {availableBeforeRequests,...amounts}=earnings;
  return {...amounts,availableBeforeRequests,reserved:reservedAmount,available:Math.max(0,availableBeforeRequests-reservedAmount),requests};
}
export async function GET(){
  try{
    const profile=await user();const d=db();const policies=await fetchMarketPolicies(d);const policy=policies[profile.tier==='pro'?'pro':'free'];
    const [balance,account]=await Promise.all([
      balances(profile.id,policy.commissionPercent,policies.sellerFeeMinimum),
      d.prepare('SELECT id FROM seller_payout_accounts WHERE owner_id=? AND is_default=1').bind(profile.id).first<{id:string}>(),
    ]);
    const publicBalance=(({availableBeforeRequests,...visible})=>visible)(balance);
    return Response.json({...publicBalance,defaultBankAccountId:account?.id??null,minimumPayout:1000,sellerFeeMinimum:policies.sellerFeeMinimum},{headers:{'Cache-Control':'private, no-store'}});
  }catch(error){return errorResponse(error)}
}
export async function POST(request:Request){
  try{
    guard(request);const profile=await user();const input=requestSchema.parse(await request.json());const d=db();
    const policies=await fetchMarketPolicies(d);const policy=policies[profile.tier==='pro'?'pro':'free'];
    const account=await d.prepare('SELECT id,encrypted_details AS encryptedDetails FROM seller_payout_accounts WHERE id=? AND owner_id=?').bind(input.bankAccountId,profile.id).first<{id:string;encryptedDetails:string}>();
    if(!account)throw new HttpError(404,'Choose a saved bank account.');
    const currentBalance=await balances(profile.id,policy.commissionPercent,policies.sellerFeeMinimum);
    const payoutRequestId=crypto.randomUUID();
    const result=await d.prepare(`INSERT INTO seller_payout_requests(id,seller_id,bank_account_id,encrypted_bank_details,amount,currency,status)
      SELECT ?,?,?,?,?, 'IDR','REQUESTED'
      WHERE ? <= MAX(0,? - COALESCE((SELECT SUM(amount) FROM seller_payout_requests WHERE seller_id=? AND status IN ('REQUESTED','PROCESSING','PAID')),0))
        AND NOT EXISTS(SELECT 1 FROM seller_payout_requests WHERE seller_id=? AND status IN ('REQUESTED','PROCESSING'))`).bind(payoutRequestId,profile.id,account.id,account.encryptedDetails,input.amount,input.amount,currentBalance.availableBeforeRequests,profile.id,profile.id).run();
    if(!result.meta.changes){
      const balance=await balances(profile.id,policy.commissionPercent,policies.sellerFeeMinimum);
      if(input.amount>balance.available)throw new HttpError(409,'The withdrawal amount exceeds your available balance.');
      throw new HttpError(409,'You already have a withdrawal request being processed.');
    }

    const sellerName=String(profile.display_name??profile.username??'A seller');
    const bank=await decryptBankDetails(account.encryptedDetails,profile.id,account.id).catch(()=>null);
    const hasAutoPayoutChannel=Boolean(bank?.verified&&bank.bankCode&&bank.bankCode!=='OTHER'&&hasXenithPaymentConfig());

    if(hasAutoPayoutChannel&&bank){
      let merchantHasBalance=false;
      try{
        const bal=await getXenithMerchantBalance();
        merchantHasBalance=bal.merchantBalance>=input.amount;
      }catch(error){
        console.error('auto_payout_balance_check_failed',{requestId:payoutRequestId,error:error instanceof Error?error.message:'unknown error'});
      }

      if(merchantHasBalance){
        const claimed=await d.prepare("UPDATE seller_payout_requests SET status='PROCESSING',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='REQUESTED'").bind(payoutRequestId).run();
        if(claimed.meta.changes){
          const baseUrl=process.env.VIVREPLAY_PUBLIC_URL?.trim().replace(/\/$/,'')||'https://vivreplay.com';
          const origin=getXenithMode()==='sandbox'?new URL(request.url).origin:baseUrl;
          const callbackUrl=process.env.XENITH_CALLBACK_URL?.trim()||`${origin}/api/checkout/xenith/callback`;
          try{
            const payout=await createXenithPayout({
              referenceCode:payoutRequestId,
              customerReference:profile.id,
              amount:input.amount,
              payoutMethod:bank.payoutMethod??'BANK_TRANSFER',
              channel:bank.bankCode!,
              accountNumber:bank.accountNumber,
              accountHolderName:bank.accountHolder,
              description:`VivrePlay Seller Payout ${payoutRequestId.slice(0,8)}`,
              callbackUrl,
            });
            const payoutId=String(payout.id??'').trim()||payoutRequestId;
            const rawStatus=String(payout.status??'').trim().toUpperCase();
            const nextStatus=['SUCCESS','SUCCEEDED','COMPLETED'].includes(rawStatus)?'PAID':rawStatus==='FAILED'?'FAILED':'PROCESSING';
            const failureReason=nextStatus==='FAILED'?String(payout.failedReason??payout.failureReason??'Xenithpay payout failed.').slice(0,500):null;
            await d.prepare("UPDATE seller_payout_requests SET status=?,transaction_reference=?,failure_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PROCESSING'").bind(nextStatus,payoutId,failureReason,payoutRequestId).run();
            if(nextStatus==='FAILED'){
              throw new HttpError(400,failureReason??'Payout could not be completed. Check your payout account details.');
            }
            return Response.json({ok:true,autoDispatched:true,status:nextStatus,transactionReference:payoutId},{status:201,headers:{'Cache-Control':'no-store'}});
          }catch(err){
            if(err instanceof HttpError)throw err;
            if(err instanceof XenithApiError&&err.status>=400&&err.status<500){
              await d.prepare("UPDATE seller_payout_requests SET status='FAILED',failure_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PROCESSING'").bind(err.message.slice(0,500),payoutRequestId).run();
              throw new HttpError(400,err.message);
            }
            console.error('auto_payout_dispatch_fallback',{requestId:payoutRequestId,error:err instanceof Error?err.message:'unknown error'});
            await d.prepare("UPDATE seller_payout_requests SET status='REQUESTED',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PROCESSING'").bind(payoutRequestId).run();
          }
        }
      }
    }

    await Promise.all([
      emailPayoutRequest({requestId:payoutRequestId,seller:sellerName,amount:input.amount,currency:'IDR'}).catch(error=>console.error('admin_payout_email_failed',{requestId:payoutRequestId,error:error instanceof Error?error.message:'unknown error'})),
      notifyAdminsPush({title:'New Payout Request',body:`${sellerName} requested IDR ${input.amount.toLocaleString('id-ID')}`,url:'/admin?section=payouts',tag:`admin-payout-${payoutRequestId}`}),
    ]);
    return Response.json({ok:true,autoDispatched:false},{status:201,headers:{'Cache-Control':'no-store'}});
  }catch(error){return errorResponse(error)}
}
