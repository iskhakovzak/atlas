import {parseCustomerEngagement,recordCustomerEngagement} from '@/lib/market/customer-engagement-server';
import {failure,HttpError,identity,rateLimit,requestJson,sameOrigin} from '@/lib/market/server';

export async function POST(request:Request){
 try{
  const body=await requestJson(request,8192);
  sameOrigin(request);
  const user=await identity();
  const batch=parseCustomerEngagement(body);
  if(!batch)throw new HttpError(400,'err_9');
  await rateLimit(user.userId+':customer-engagement',60,10*60_000);
  await recordCustomerEngagement(user.userId,batch);
  return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 }catch(error){return failure(error,request)}
}
