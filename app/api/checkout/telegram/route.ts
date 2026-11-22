import {z} from 'zod';
import {customerStatus, failure, HttpError, identity, json, rateLimit, requestJson, sameOrigin} from '@/lib/market/server';
import {makeOrderInvite} from '@/lib/market/telegram-commerce-server';

const payload=z.object({batchId:z.string().min(1).max(80)});

export async function POST(request:Request) {
  try {
    sameOrigin(request);
    const user=await identity();
    await rateLimit(user.userId+':checkout-telegram',30,60_000);
    if (await customerStatus(user.userId)==='blocked') throw new HttpError(403,'err_11');
    const input=payload.safeParse(await requestJson(request,2048));
    if (!input.success) throw new HttpError(400,'err_10');
    return json(await makeOrderInvite(user.userId,input.data.batchId));
  } catch(error) {return failure(error,request)}
}
