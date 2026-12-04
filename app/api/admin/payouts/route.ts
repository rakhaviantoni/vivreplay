import {z} from 'zod';
import {db,errorResponse,HttpError,guard} from '@/lib/server/store';
import {isCurrentUserAdmin} from '@/lib/server/admin-auth';
import {decryptBankDetails} from '@/lib/server/payout-accounts';
import {computePayoutFee} from '@/lib/market/payout-settlement';
import {createXenithPayout,getXenithMode,hasXenithPaymentConfig,XenithApiError} from '@/lib/server/xenith';

const updateSchema=z.object({
  id:z.string().uuid(),
  action:z.enum(['SEND_XENITH']).optional(),
  status:z.enum(['PROCESSING','PAID','FAILED']).optional(),
  transactionReference:z.string().trim().max(160).optional(),
  failureReason:z.string().trim().min(3).max(500).optional(),
});
export async function GET(){
  if(!await isCurrentUserAdmin())return Response.json({error:'Admin access is required.'},{status:403});
  try{
    const rows=(await db().prepare(`SELECT r.id,r.seller_id AS sellerId,r.bank_account_id AS bankAccountId,r.encrypted_bank_details AS encryptedBankDetails,r.amount,r.currency,r.status,r.transaction_reference AS transactionReference,r.failure_reason AS failureReason,r.created_at AS createdAt,r.updated_at AS updatedAt,p.display_name AS seller,p.username
      FROM seller_payout_requests r JOIN profiles p ON p.id=r.seller_id ORDER BY CASE r.status WHEN 'REQUESTED' THEN 0 WHEN 'PROCESSING' THEN 1 ELSE 2 END,r.created_at DESC LIMIT 200`).all<Record<string,unknown>>()).results;
    const requests=await Promise.all(rows.map(async row=>({id:String(row.id),sellerId:String(row.sellerId),seller:String(row.seller??row.username),amount:Number(row.amount),currency:String(row.currency),status:String(row.status),transactionReference:row.transactionReference??null,failureReason:row.failureReason??null,createdAt:String(row.createdAt),updatedAt:String(row.updatedAt),bank:await decryptBankDetails(String(row.encryptedBankDetails),String(row.sellerId),String(row.bankAccountId))})));
    return Response.json({requests},{headers:{'Cache-Control':'private, no-store'}});
  }catch(error){return errorResponse(error)}
}
export async function PATCH(request:Request){
  try{
    guard(request);if(!await isCurrentUserAdmin())throw new HttpError(403,'Admin access is required.');
    const input=updateSchema.parse(await request.json());const d=db();
    const current=await d.prepare('SELECT r.id,r.seller_id AS sellerId,r.bank_account_id AS bankAccountId,r.encrypted_bank_details AS encryptedBankDetails,r.amount,r.status,p.tier FROM seller_payout_requests r LEFT JOIN profiles p ON p.id=r.seller_id WHERE r.id=?').bind(input.id).first<{id:string;sellerId:string;bankAccountId:string;encryptedBankDetails:string;amount:number;status:string;tier:string|null}>();
    if(!current)throw new HttpError(404,'Withdrawal request not found.');

    if(input.action==='SEND_XENITH'){
      if(current.status!=='REQUESTED')throw new HttpError(409,'Only requested withdrawals can be sent via Xenithpay.');
      if(!hasXenithPaymentConfig())throw new HttpError(503,'Xenithpay credentials are not configured.');
      const bank=await decryptBankDetails(current.encryptedBankDetails,current.sellerId,current.bankAccountId);
      if(!bank.bankCode)throw new HttpError(400,'This bank account was saved without a Xenithpay bank code. Ask the seller to update their payout account from the bank dropdown, or process manually.');
      const baseUrl=process.env.VIVREPLAY_PUBLIC_URL?.trim().replace(/\/$/,'')||'https://vivreplay.com';
      const origin=getXenithMode()==='sandbox'?new URL(request.url).origin:baseUrl;
      const callbackUrl=process.env.XENITH_CALLBACK_URL?.trim()||`${origin}/api/checkout/xenith/callback`;
      const netTransferAmount=computePayoutFee({amount:current.amount,isPro:current.tier==='pro'}).netAmount;
      let payout:Record<string,unknown>;
      try{
        payout=await createXenithPayout({
          referenceCode:current.id,
          customerReference:current.sellerId,
          amount:netTransferAmount,
          payoutMethod:bank.payoutMethod??'BANK_TRANSFER',
          channel:bank.bankCode,
          accountNumber:bank.accountNumber,
          accountHolderName:bank.accountHolder,
          description:`VivrePlay Seller Payout ${current.id.slice(0,8)}`,
          callbackUrl,
        });
      }catch(err){
        if(err instanceof XenithApiError)throw new HttpError(err.status>=400&&err.status<500?400:502,err.message);
        throw err;
      }
      const payoutId=String(payout.id??'').trim()||current.id;
      const rawStatus=String(payout.status??'').trim().toUpperCase();
      const nextStatus=['SUCCESS','SUCCEEDED','COMPLETED'].includes(rawStatus)?'PAID':rawStatus==='FAILED'?'FAILED':'PROCESSING';
      const failureReason=nextStatus==='FAILED'?String(payout.failedReason??payout.failureReason??'Xenithpay payout failed.').slice(0,500):null;
      const result=await d.prepare('UPDATE seller_payout_requests SET status=?,transaction_reference=?,failure_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status=?').bind(nextStatus,payoutId,failureReason,input.id,current.status).run();
      if(!result.meta.changes)throw new HttpError(409,'This withdrawal was updated elsewhere. Refresh the page.');
      return Response.json({ok:true,status:nextStatus,transactionReference:payoutId});
    }

    if(!input.status)throw new HttpError(400,'Status is required.');
    if(current.status==='REQUESTED'&&input.status!=='PROCESSING')throw new HttpError(409,'Move the request to processing first.');
    if(current.status==='PROCESSING'&&!['PAID','FAILED'].includes(input.status))throw new HttpError(409,'This withdrawal is already processing.');
    if(current.status!=='REQUESTED'&&current.status!=='PROCESSING')throw new HttpError(409,'This withdrawal is already closed.');
    if(input.status==='PAID'&&!input.transactionReference?.trim())throw new HttpError(400,'Add the transfer reference before marking this withdrawal paid.');
    if(input.status==='FAILED'&&!input.failureReason?.trim())throw new HttpError(400,'Add a short reason before marking this withdrawal failed.');
    const result=await d.prepare('UPDATE seller_payout_requests SET status=?,transaction_reference=?,failure_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status=?').bind(input.status,input.transactionReference?.trim()||null,input.failureReason?.trim()||null,input.id,current.status).run();
    if(!result.meta.changes)throw new HttpError(409,'This withdrawal was updated elsewhere. Refresh the page.');
    return Response.json({ok:true});
  }catch(error){return errorResponse(error)}
}
