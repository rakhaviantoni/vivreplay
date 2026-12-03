import {db,errorResponse,user} from '@/lib/server/store';
import {listAvailableTopupPromos,previewCheckoutPromo,previewTopupPromo} from '@/lib/server/credit-promos';

export async function GET(request:Request){
  try{
    const profile=await user();
    const url=new URL(request.url);
    const scope=url.searchParams.get('scope');
    const amount=Math.max(0,Math.round(Number(url.searchParams.get('amount')??0)));
    if(url.searchParams.get('list')==='1'){
      const promos=await listAvailableTopupPromos(db(),{profileId:profile.id,amount});
      return Response.json({promos},{headers:{'Cache-Control':'private, no-store'}});
    }
    const code=url.searchParams.get('code');
    if(scope==='checkout'){
      const buyerServiceFee=Math.max(0,Math.round(Number(url.searchParams.get('buyerServiceFee')??0)));
      const preview=await previewCheckoutPromo(db(),{profileId:profile.id,subtotal:amount,buyerServiceFee,code});
      return Response.json(preview,{headers:{'Cache-Control':'private, no-store'}});
    }
    const preview=await previewTopupPromo(db(),{profileId:profile.id,amount,code});
    return Response.json(preview,{headers:{'Cache-Control':'private, no-store'}});
  }catch(error){
    return errorResponse(error);
  }
}
