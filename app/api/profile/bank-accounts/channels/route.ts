import {errorResponse,user} from '@/lib/server/store';
import {DEFAULT_IDR_PAYOUT_CHANNELS,getXenithPayoutChannels,hasXenithPaymentConfig} from '@/lib/server/xenith';

export async function GET(){
  try{
    await user();
    if(!hasXenithPaymentConfig()){
      return Response.json({channels:DEFAULT_IDR_PAYOUT_CHANNELS,configured:false,fallback:true},{headers:{'Cache-Control':'private, no-store'}});
    }
    try{
      const channels=await getXenithPayoutChannels();
      if(channels.length>0){
        return Response.json({channels,configured:true,fallback:false},{headers:{'Cache-Control':'private, no-store'}});
      }
      return Response.json({channels:DEFAULT_IDR_PAYOUT_CHANNELS,configured:true,fallback:true},{headers:{'Cache-Control':'private, no-store'}});
    }catch(error){
      console.error('xenith_payout_channels_failed',{error:error instanceof Error?error.message:'unknown'});
      return Response.json({channels:DEFAULT_IDR_PAYOUT_CHANNELS,configured:true,fallback:true},{headers:{'Cache-Control':'private, no-store'}});
    }
  }catch(error){return errorResponse(error)}
}
