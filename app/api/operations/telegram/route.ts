import {z} from 'zod';
import {failure, HttpError, identity, json, rateLimit, recordAudit, requestJson, requirePermission, sameOrigin} from '@/lib/market/server';
import {enqueueSupportReply, flushLiveTelegram, telegramDialog, telegramInbox} from '@/lib/market/telegram-commerce-server';

const reply=z.object({subject:z.string().regex(/^tg:\d{1,20}$/),text:z.string().trim().min(1).max(3800),key:z.string().uuid()});

export async function GET(request:Request) {
  try {
    await requirePermission(await identity(),'support.reply');
    const params=new URL(request.url).searchParams;
    const subject=params.get('dialog');
    if (!subject) return json(await telegramInbox(params.get('q')??''));
    const dialog=await telegramDialog(subject);
    if (!dialog) throw new HttpError(404,'err_6');
    return json(dialog);
  } catch(error) {return failure(error,request)}
}

export async function POST(request:Request) {
  try {
    sameOrigin(request);
    const user=await identity();
    await requirePermission(user,'support.reply');
    await rateLimit(user.userId+':telegram-reply',45,60_000);
    const input=reply.safeParse(await requestJson(request,24_000));
    if(!input.success)throw new HttpError(400,'err_16');
    await enqueueSupportReply(input.data.subject,input.data.text,input.data.key);
    await recordAudit(user,'telegram.reply','support');
    await flushLiveTelegram(request).catch(()=>undefined);
    return json(await telegramDialog(input.data.subject));
  } catch(error) {return failure(error,request)}
}
