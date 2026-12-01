import {z} from 'zod';
import {db,errorResponse,guard,HttpError,user} from '@/lib/server/store';
import {hasXenithPaymentConfig,inquireXenithPayoutAccount,XenithApiError} from '@/lib/server/xenith';
import {normalizeVerificationName} from '@/lib/server/seller-verification';

const schema=z.object({
  payoutMethod:z.enum(['BANK_TRANSFER','EWALLET']).default('BANK_TRANSFER'),
  bankCode:z.string().trim().min(2).max(40),
  accountNumber:z.string().trim().regex(/^\d{6,34}$/),
});

export async function POST(request:Request){
  try{
    guard(request);
    const profile=await user();
    if(!hasXenithPaymentConfig())throw new HttpError(503,'Bank account verification is temporarily unavailable.');
    const input=schema.parse(await request.json());
    try{
      const result=await inquireXenithPayoutAccount({
        payoutMethod:input.payoutMethod,
        channel:input.bankCode,
        accountNumber:input.accountNumber,
      });
      const matchedProfileName=normalizeVerificationName(result.accountHolderName)===normalizeVerificationName(profile.display_name);
      await db()
        .prepare('UPDATE profiles SET bank_verified_at = COALESCE(bank_verified_at, CURRENT_TIMESTAMP), verified_legal_name = ? WHERE id = ?')
        .bind(result.accountHolderName,profile.id)
        .run()
        .catch(()=>undefined);
      return Response.json({...result,matchedProfileName},{headers:{'Cache-Control':'private, no-store'}});
    }catch(error){
      if(error instanceof XenithApiError){
        throw new HttpError(error.status>=400&&error.status<500?400:502,error.message);
      }
      throw error;
    }
  }catch(error){return errorResponse(error)}
}
