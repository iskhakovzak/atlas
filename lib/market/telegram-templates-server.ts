import {daysRangeFor} from './delivery-speed';
import {parcelStageOf, type Pricing} from './domain';
import {localizedParcelStages} from './i18n';
import {orderCustomerTotal} from './order-groups';
import {database} from './server';
import {botLang} from '../auth/telegram-bot';
import {defaultTemplates, fillTemplate, rankTemplates, templateLibrarySchema, templateWords, type SupportTemplate, type TemplateLanguage, type TemplateValues} from './telegram-templates';
import {customerOrder, customerOrders, type TelegramOrder} from './telegram-orders-server';
import type {StaffTicket} from './telegram-tickets-server';
import {intlLocale, toCyrillic} from './uz-cyrl';

// The template library and how often each is used live in market_settings (no table of their own).
const librarySetting='telegram-templates', usageSetting='telegram-template-usage';

export async function templateLibrary():Promise<SupportTemplate[]> {
  const row=await database().prepare('SELECT value FROM market_settings WHERE key=?').bind(librarySetting).first<{value:string}>().catch(()=>null);
  if (!row) return defaultTemplates;
  try {
    const parsed=templateLibrarySchema.safeParse(JSON.parse(row.value));
    return parsed.success?parsed.data:defaultTemplates;
  } catch {return defaultTemplates}
}

/** Saves an edited library; `null` restores the defaults. Throws a ZodError on invalid input. */
export async function saveTemplateLibrary(list:unknown,by:string) {
  const db=database();
  if (list===null) {
    await db.prepare('DELETE FROM market_settings WHERE key=?').bind(librarySetting).run();
    return defaultTemplates;
  }
  const value=templateLibrarySchema.parse(list);
  await db.prepare(`INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
    .bind(librarySetting,JSON.stringify(value),Date.now(),by.slice(0,160)).run();
  return value;
}

export async function templateUsage():Promise<Record<string,number>> {
  const row=await database().prepare('SELECT value FROM market_settings WHERE key=?').bind(usageSetting).first<{value:string}>().catch(()=>null);
  try {
    const value=row?JSON.parse(row.value) as unknown:{};
    return value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([,count])=>typeof count==='number')) as Record<string,number>:{};
  } catch {return {}}
}

/** One more use of a template (its id is checked against the library before this is called). */
export async function countTemplateUse(id:string) {
  if (!/^[a-z0-9-]{1,16}$/.test(id)) return;
  await database().prepare(`INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,json_object(?,1),?,'telegram-bot')
    ON CONFLICT(key) DO UPDATE SET value=json_set(value,'$."'||?||'"',COALESCE(json_extract(value,'$."'||?||'"'),0)+1),updated_at=excluded.updated_at`)
    .bind(usageSetting,id,Date.now(),id,id).run();
}

const etaCopy={ru:(a:number,b:number)=>a+'–'+b+' дней',uz:(a:number,b:number)=>a+'–'+b+' kun',en:(a:number,b:number)=>a+'–'+b+' days'};

/** The values for {name} {order} {sum} {stage} {eta}: the ticket's order, else the customer's latest one. */
export async function templateValues(ticket:Pick<StaffTicket,'subject'|'name'|'order_id'>,lang:TemplateLanguage):Promise<TemplateValues> {
  const record:TelegramOrder|null=ticket.order_id?await customerOrder(ticket.subject,ticket.order_id):(await customerOrders(ticket.subject,0,1))[0]??null;
  const name=ticket.name.trim().split(/\s+/)[0]??'';
  if (!record) return {name};
  const {order}=record, base=lang==='oz'?'uz':lang;
  const range=daysRangeFor({} as Pricing,[order.product.country],order.quote.deliverySpeed??'express');
  return {
    name,
    order:order.id,
    sum:new Intl.NumberFormat(intlLocale(lang),{style:'currency',currency:'UZS',maximumFractionDigits:0}).format(orderCustomerTotal(order)),
    stage:order.cancelled?'':localizedParcelStages(lang)[parcelStageOf(order)],
    eta:range?(lang==='oz'?toCyrillic(etaCopy.uz(range[0],range[1])):etaCopy[base](range[0],range[1])):'',
  };
}

/** The library for the web inbox: most used first, each text in the customer's language with the order filled in. */
export async function filledTemplates(ticket:Pick<StaffTicket,'subject'|'name'|'order_id'|'locale'>) {
  const lang=botLang(ticket.locale);
  const [library,usage,values]=await Promise.all([templateLibrary(),templateUsage(),templateValues(ticket,lang)]);
  return rankTemplates(library,usage).map(item=>({id:item.id,category:item.category,label:item.label,...fillTemplate(templateWords(item.text,lang),values)}));
}
