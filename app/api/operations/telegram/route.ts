import {z} from 'zod';
import {failure, HttpError, identity, json, rateLimit, recordAudit, requestJson, requirePermission, sameOrigin} from '@/lib/market/server';
import {enqueueSupportReply, flushLiveTelegram, telegramDialog, telegramInbox} from '@/lib/market/telegram-commerce-server';
import {markTicket} from '@/lib/market/telegram-tickets-server';

const subjectSchema=z.string().regex(/^tg:\d{1,20}$/);
const ticketSchema=z.string().regex(/^[a-f0-9]{32}$/);
const reply=z.object({subject:subjectSchema,ticket:ticketSchema.optional(),text:z.string().trim().min(1).max(3800),key:z.string().uuid()});
const update=z.object({subject:subjectSchema,ticket:ticketSchema,action:z.enum(['close','reopen'])});

export async function GET(request:Request) {
  try {
    await requirePermission(await identity(),'support.reply');
    const params=new URL(request.url).searchParams;
    const subject=params.get('dialog');
    if (!subject) return json(await telegramInbox(params.get('q')??''));
    const ticket=params.get('ticket');
    if (ticket!==null&&!ticketSchema.safeParse(ticket).success) throw new HttpError(400,'err_16');
    const dialog=await telegramDialog(subject,ticket,params.get('view')==='ticket');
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
    const input=z.union([reply,update]).safeParse(await requestJson(request,24_000));
    if(!input.success)throw new HttpError(400,'err_16');
    const data=input.data;
    if ('action' in data) {
      const selected=await telegramDialog(data.subject,data.ticket);
      if(!selected?.selected)throw new HttpError(404,'err_6');
      await markTicket(data.ticket,data.subject,data.action);
      await recordAudit(user,'telegram.ticket.'+data.action,'support',data.ticket);
    } else {
      const job=await enqueueSupportReply(data.subject,data.text,data.key,data.ticket);
      await flushLiveTelegram(request,[job]).catch(()=>undefined);
      await recordAudit(user,'telegram.reply','support',data.ticket);
    }
    return json(await telegramDialog(data.subject,data.ticket));
  } catch(error) {return failure(error,request)}
}
