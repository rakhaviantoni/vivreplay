import {errorResponse,user} from '@/lib/server/store';
import {getXenithPayoutChannels,hasXenithPaymentConfig} from '@/lib/server/xenith';

export async function GET(){
  try{
    await user();
    if(!hasXenithPaymentConfig()){
      return Response.json({channels:[],configured:false},{headers:{'Cache-Control':'private, no-store'}});
    }
    try{
      const channels=await getXenithPayoutChannels();
      return Response.json({channels,configured:true},{headers:{'Cache-Control':'private, no-store'}});
    }catch(error){
      console.error('xenith_payout_channels_failed',{error:error instanceof Error?error.message:'unknown'});
      return Response.json({channels:[],configured:true,unavailable:true},{headers:{'Cache-Control':'private, no-store'}});
    }
  }catch(error){return errorResponse(error)}
}
