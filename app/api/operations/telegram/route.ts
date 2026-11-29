import {z} from 'zod';
import {failure, HttpError, identity, json, operator, rateLimit, recordAudit, requestJson, requirePermission, sameOrigin} from '@/lib/market/server';
import {enqueueSupportReply, flushLiveTelegram, telegramDialog, telegramInbox} from '@/lib/market/telegram-commerce-server';
import {markTicket} from '@/lib/market/telegram-tickets-server';
import {filledTemplates, saveTemplateLibrary, templateLibrary, templateUsage} from '@/lib/market/telegram-templates-server';
import {defaultTemplates} from '@/lib/market/telegram-templates';
import {aiStatus, draftForTicket, saveAiSettings} from '@/lib/market/ai-replies-server';

const subjectSchema=z.string().regex(/^tg:\d{1,20}$/);
const ticketSchema=z.string().regex(/^[a-f0-9]{32}$/);
const reply=z.object({subject:subjectSchema,ticket:ticketSchema.optional(),text:z.string().trim().min(1).max(3800),key:z.string().uuid()});
const update=z.object({subject:subjectSchema,ticket:ticketSchema,action:z.enum(['close','reopen'])});
const assist=z.object({subject:subjectSchema,ticket:ticketSchema,action:z.literal('ai-draft')});
const settings=z.object({settings:z.object({ai:z.unknown().optional(),templates:z.unknown().optional()}).strict()});

/** What the web inbox offers next to the reply box: the filled templates and whether the AI draft button shows. */
async function withAssist(dialog:NonNullable<Awaited<ReturnType<typeof telegramDialog>>>) {
  const status=await aiStatus();
  return {...dialog,assist:{
    templates:dialog.selected&&dialog.selected.status!=='draft'?await filledTemplates(dialog.selected):[],
    ai:status.available&&status.settings.mode!=='off',
  }};
}

export async function GET(request:Request) {
  try {
    const user=await identity();
    await requirePermission(user,'support.reply');
    const params=new URL(request.url).searchParams;
    if (params.get('settings')==='1') {
      const [library,usage,ai]=await Promise.all([templateLibrary(),templateUsage(),aiStatus()]);
      return json({templates:library,custom:library!==defaultTemplates,usage,ai,canManageAi:operator(user.email??'')});
    }
    const subject=params.get('dialog');
    if (!subject) return json(await telegramInbox(params.get('q')??''));
    const ticket=params.get('ticket');
    if (ticket!==null&&!ticketSchema.safeParse(ticket).success) throw new HttpError(400,'err_16');
    const dialog=await telegramDialog(subject,ticket,params.get('view')==='ticket');
    if (!dialog) throw new HttpError(404,'err_6');
    return json(await withAssist(dialog));
  } catch(error) {return failure(error,request)}
}

export async function POST(request:Request) {
  try {
    sameOrigin(request);
    const user=await identity();
    await requirePermission(user,'support.reply');
    await rateLimit(user.userId+':telegram-reply',45,60_000);
    const body=await requestJson(request,120_000);
    const settingsInput=settings.safeParse(body);
    if (settingsInput.success) {
      const {ai,templates}=settingsInput.data.settings;
      // The AI mode and its spending cap are the primary operator's decision; templates are for everyone in support.
      if (ai!==undefined) {
        if (!operator(user.email??'')) throw new HttpError(403,'err_1');
        try {await saveAiSettings(ai,user.email??user.userId)} catch {throw new HttpError(400,'err_16')}
        await recordAudit(user,'telegram.ai.settings','support','ai-replies');
      }
      if (templates!==undefined) {
        try {await saveTemplateLibrary(templates,user.email??user.userId)} catch {throw new HttpError(400,'err_16')}
        await recordAudit(user,'telegram.templates.save','support','telegram-templates');
      }
      const [library,usage,status]=await Promise.all([templateLibrary(),templateUsage(),aiStatus()]);
      return json({templates:library,custom:library!==defaultTemplates,usage,ai:status,canManageAi:operator(user.email??'')});
    }
    const assistInput=assist.safeParse(body);
    if (assistInput.success) {
      const selected=await telegramDialog(assistInput.data.subject,assistInput.data.ticket);
      if(!selected?.selected)throw new HttpError(404,'err_6');
      const outcome=await draftForTicket(assistInput.data.ticket);
      await recordAudit(user,'telegram.ai.draft','support',assistInput.data.ticket);
      return json('draft' in outcome?{draft:outcome.draft}:{error:outcome.error});
    }
    const input=z.union([reply,update]).safeParse(body);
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
    const dialog=await telegramDialog(data.subject,data.ticket);
    return json(dialog?await withAssist(dialog):null);
  } catch(error) {return failure(error,request)}
}
