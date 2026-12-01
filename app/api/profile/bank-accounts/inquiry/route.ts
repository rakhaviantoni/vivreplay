import {z} from 'zod';
import {errorResponse,guard,HttpError,user} from '@/lib/server/store';
import {hasXenithPaymentConfig,inquireXenithPayoutAccount,XenithApiError} from '@/lib/server/xenith';

const schema=z.object({
  payoutMethod:z.enum(['BANK_TRANSFER','EWALLET']).default('BANK_TRANSFER'),
  bankCode:z.string().trim().min(2).max(40),
  accountNumber:z.string().trim().regex(/^\d{6,34}$/),
});

export async function POST(request:Request){
  try{
    guard(request);
    await user();
    if(!hasXenithPaymentConfig())throw new HttpError(503,'Bank account verification is temporarily unavailable.');
    const input=schema.parse(await request.json());
    try{
      const result=await inquireXenithPayoutAccount({
        payoutMethod:input.payoutMethod,
        channel:input.bankCode,
        accountNumber:input.accountNumber,
      });
      return Response.json(result,{headers:{'Cache-Control':'private, no-store'}});
    }catch(error){
      if(error instanceof XenithApiError){
        throw new HttpError(error.status>=400&&error.status<500?400:502,error.message);
      }
      throw error;
    }
  }catch(error){return errorResponse(error)}
}
