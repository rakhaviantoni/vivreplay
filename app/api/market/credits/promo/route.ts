import {db,errorResponse,user} from '@/lib/server/store';
import {previewTopupPromo} from '@/lib/server/credit-promos';

export async function GET(request:Request){
  try{
    const profile=await user();
    const url=new URL(request.url);
    const amount=Math.max(0,Math.round(Number(url.searchParams.get('amount')??0)));
    const code=url.searchParams.get('code');
    const preview=await previewTopupPromo(db(),{profileId:profile.id,amount,code});
    return Response.json(preview,{headers:{'Cache-Control':'private, no-store'}});
  }catch(error){
    return errorResponse(error);
  }
}
