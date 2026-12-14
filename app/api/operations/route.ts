import { z } from "zod";
import { env } from "cloudflare:workers";
import { actionSchema, applyAction } from "@/lib/market/actions";
import { promoReturns } from "@/lib/market/promo";
import { returnPromoUses } from "@/lib/market/promo-store";
import { normalizePricing, pricingRevision, pricingSchema, validateServiceCatalog } from "@/lib/market/domain";
import { policySchema } from "@/lib/market/policy";
import { canPerformAction, customerStatusAllowed, hasPermission, hasStaffAccess, operationsKindPermissions, operationsQueryPermissions, operatorActionTypes, type Permission } from "@/lib/market/access";
import { addCustomerNote, auditExport, auditFacets, auditPage, customerNotes, dashboardFor, disableStaffMember, investorSnapshot, saveAdminSettings, setAttentionDismissed, staffLastSignIns, systemStatus } from "@/lib/market/admin-server";
import { investorCsv, investorPeriods, investorReport } from "@/lib/market/investor-metrics";
import { adminSettingsSchema, auditCsv, customerRow, customersCsv, dayEnd, dayStart, staffDeactivationError } from "@/lib/market/admin-dashboard";
import { saveOrderIntake } from "@/lib/market/order-intake";
import { canSetBatchPaymentOnReceipt, isPaymentDueOnReceipt, orderPayable, parcelStageOf, pendingBatchPaymentAmount } from "@/lib/market/domain";
import {
  accessFor,
  assertPermission,
  failure,
  HttpError,
  identity,
  json,
  operator,
  operatorAccounts,
  auditEvents,
  ensurePrimaryOperator,
  persist,
  pricingAndPolicy,
  recordAudit,
  refreshCbuFx,
  requestJson,
  sameOrigin,
  savePricing,
  savePolicy,
  saveStaffMember,
  rebuildOperationalProjection,
  operationalHealth,
  operationalCustomers,
  setCustomerStatus,
  customerStatus,
  errorSummary,
  staffMembers,
  storedAccount,
} from "@/lib/market/server";
import {apiErrorMessage,requestLocale} from "@/lib/market/i18n";
import { telegramNoticesLive } from "@/lib/auth/server";
import { purgePassportScans } from "@/lib/market/passport-scans-server";
import { vitalsSummary } from "@/lib/market/telemetry-store";
import { database } from "@/lib/market/server";
import {customerActivity} from '@/lib/market/customer-activity';
import {customerTelegramDialogs,orderRequest} from '@/lib/market/telegram-commerce-server';
import {crmCatalogItemUrl,crmCatalogProductLookup,crmEngagementProducts,crmMerchantItemUrl,customerCartActivity,customerTelegramContact} from '@/lib/market/customer-crm-server';
import {customerEngagement} from '@/lib/market/customer-engagement-server';
import { operatorQueue, operatorQueueCounts } from "@/lib/market/operator-queue-server";
import { operatorQueueTabs, operatorQueueTasks, type OperatorQueueTab } from "@/lib/market/operator-queue";

const updateSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("action"),
    accountId: z.string().min(1).max(320),
    revision: z.number().int().nonnegative(),
    action: z.unknown(),
  }),
  z.object({
    kind: z.literal("order-request-accept"),
    accountId: z.string().min(1).max(320),
    revision: z.number().int().nonnegative(),
    orderId: z.string().min(1).max(120),
    batchId: z.string().min(1).max(80),
  }),
  z.object({
    kind: z.literal("policy"),
    value: policySchema.pick({ maxCartLines: true, maxCartWeightKg: true, maxMerchandiseUsd: true, blockedCategories: true, restrictedTerms: true }),
  }),
  z.object({
    kind: z.literal("pricing"),
    value: pricingSchema.pick({
      fx: true,
      perKg: true,
      perKgUsd: true,
      standardPerKgUsd: true,
      margin: true,
      buyoutFee: true,
      conversionFee: true,
      deliveryMargin: true,
      optionalServices: true,
      reserve: true,
      divisor: true,
      storeShippingFreeFromUsd: true,
      fxSource: true,
      fxMarkup: true,
      customsAllowanceUsd: true,
      customsRate: true,
      customsMinimumPerKg: true,
      customsHelpFee: true,
      rates: true,
      countryOverrides: true,
      deliveryDays: true,
      standardDeliveryDays: true,
      serviceCatalog: true,
    }),
  }),
  z.object({
    kind: z.literal("staff"),
    value: z.object({
      email: z.string().trim().email().max(320),
      displayName: z.string().trim().min(2).max(120),
      role: z.enum(["support", "procurement", "warehouse", "finance", "admin"]),
      status: z.enum(["invited", "active", "disabled"]),
    }),
  }),
  z.object({kind:z.literal("projection-rebuild")}),
  z.object({kind:z.literal("passport-scans-purge")}),
  z.object({kind:z.literal("fx-refresh")}),
  z.object({kind:z.literal("customer-status"),accountId:z.string().min(1).max(320),status:z.enum(["active","review","blocked"])}),
  z.object({kind:z.literal("customer-note"),accountId:z.string().min(1).max(320),text:z.string().trim().min(1).max(1000)}),
  z.object({kind:z.literal("staff-deactivate"),email:z.string().trim().email().max(320),reason:z.string().trim().min(2).max(500)}),
  z.object({kind:z.literal("attention-dismissal"),id:z.string().min(1).max(1000),dismissed:z.boolean()}),
  z.object({kind:z.literal("admin-settings"),value:adminSettingsSchema.pick({attention:true})}),
  z.object({kind:z.literal("checkout-intake"),paused:z.boolean(),expectedUpdatedAt:z.number().int().nonnegative()}),
]);
const csv=(body:string,filename:string)=>new Response(body,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="${filename}"`,'Cache-Control':'no-store'}});

type OrderRequestReview={id:string;batch_id:string;confirmed_at:number|null;operator_confirmed_at:number|null};
const requestReview=(row:OrderRequestReview)=>({
  id:row.id,batchId:row.batch_id,confirmedAt:row.confirmed_at,operatorConfirmedAt:row.operator_confirmed_at,
});
const hasManualOrderReview=(row:OrderRequestReview|null)=>!!row&&(row.confirmed_at!==null||row.operator_confirmed_at!==null);

async function acceptOrderRequest(
  input:Extract<z.infer<typeof updateSchema>,{kind:'order-request-accept'}>,
  user:{userId:string;email:string},
){
  const current=await storedAccount(input.accountId);
  const order=current.state.orders.find(item=>item.id===input.orderId);
  if(!order?.manualCheckout||order.batchId!==input.batchId||order.cancelled||order.status>=5)
    throw new HttpError(404,'err_6');
  const review=await orderRequest(current.id,input.batchId);
  if(!review)throw new HttpError(404,'err_6');
  if(review.operator_confirmed_at!==null)return json({request:requestReview(review)});
  if(current.revision!==input.revision)throw new HttpError(409,'err_4');

  const now=Date.now(),db=database();
  await db.batch([
    db.prepare(`UPDATE market_order_requests SET operator_confirmed_at=?
      WHERE id=? AND account_id=? AND batch_id=? AND operator_confirmed_at IS NULL
        AND EXISTS (SELECT 1 FROM market_accounts WHERE user_id=? AND revision=?)`)
      .bind(now,review.id,current.id,input.batchId,current.id,input.revision),
    db.prepare(`INSERT INTO market_audit_events (id,actor_id,actor_email,action,entity_type,entity_id,details,created_at)
      SELECT ?,?,?,'order.request-accept','order',?,?,? WHERE changes()=1`)
      .bind(crypto.randomUUID(),user.userId,user.email.toLowerCase(),order.id,JSON.stringify({accountId:current.id,batchId:input.batchId}),now),
  ]);
  const accepted=await orderRequest(current.id,input.batchId);
  if(!accepted||accepted.operator_confirmed_at===null)throw new HttpError(409,'err_4');
  return json({request:requestReview(accepted)});
}

/** Query sections of GET: each one only for its right, each answers alone (no account documents in these responses). */
async function querySection(request:Request,user:{userId:string;email:string},access:Awaited<ReturnType<typeof accessFor>>){
  const params=new URL(request.url).searchParams;
  const section=['audit','customers','customer','system','investor'].find(name=>params.has(name));
  if(!section)return null;
  assertPermission(access,operationsQueryPermissions[section]);
  if(section==='audit'){
    const query={actor:params.get('actor')??undefined,entity:params.get('entity')??undefined,from:dayStart(params.get('from')),to:dayEnd(params.get('to')),q:params.get('q')??undefined,page:Number(params.get('page')??'1')||1,pageSize:Number(params.get('pageSize')??'')||undefined};
    if(params.get('audit')==='csv'){const events=await auditExport(query);await recordAudit(user,'audit.export','system',undefined,{count:events.length});return csv(auditCsv(events),`atlas-audit-${new Date().toISOString().slice(0,10)}.csv`);}
    const [page,facets]=await Promise.all([auditPage(query),auditFacets()]);
    return json({audit:page.events,total:page.total,page:page.page,pages:page.pages,pageSize:page.pageSize,facets});
  }
  if(section==='customers'){
    const [accounts,statuses]=await Promise.all([operatorAccounts(),operationalCustomers()]);
    if(params.get('customers')==='list')return json({accounts,customerStatuses:statuses});
    const rows=accounts.map(account=>customerRow(account,statuses[account.id]??'active'));
    await recordAudit(user,'customers.export','customer',undefined,{count:rows.length});
    return csv(customersCsv(rows),`atlas-customers-${new Date().toISOString().slice(0,10)}.csv`);
  }
  if(section==='customer'){
    const id=params.get('customer')??'';
    const support=hasPermission(access,'support.reply'),primaryOperator=access.operator&&operator(user.email);
    const [account,status,notes,activity,dialogs,telegram,reviews,engagement,cartActivity]=await Promise.all([
      storedAccount(id),customerStatus(id),customerNotes(id),customerActivity(database(),id),
      support?customerTelegramDialogs(id):[],support?customerTelegramContact(id):null,
      database().prepare('SELECT id,batch_id,confirmed_at,operator_confirmed_at FROM market_order_requests WHERE account_id=?')
        .bind(id).all<OrderRequestReview>().then(result=>new Map(result.results.map(row=>[row.batch_id,row]))),
      primaryOperator?customerEngagement(id):null,primaryOperator?customerCartActivity(id):null,
    ]);
    const lookup=engagement?.products.length||[...account.state.orders,...account.state.cart].some(line=>!line.product.sourceUrl)
      ? await crmCatalogProductLookup() : ()=>undefined;
    const links=(item:(typeof account.state.cart)[number]|(typeof account.state.orders)[number])=>({
      sourceUrl:crmMerchantItemUrl(item.product,item.variant),catalogUrl:crmCatalogItemUrl(item.product.id,lookup),
    });
    const canRecordPayment=canPerformAction(access,'manual-payment-on-receipt');
    const offers=new Map<string,{batchId:string;amount:number;enabled:boolean}|undefined>();
    const orders=account.state.orders.map(order=>{
      const batchId=order.manualCheckout?order.batchId:undefined,review=batchId?reviews.get(batchId):undefined;
      let receiptOffer;
      if(canRecordPayment&&batchId&&hasManualOrderReview(review??null)&&!order.cancelled&&order.payment?.status==='pending'){
        if(!offers.has(batchId)){
          const enabled=!isPaymentDueOnReceipt(order);
          offers.set(batchId,canSetBatchPaymentOnReceipt(account.state,batchId,enabled)
            ? {batchId,amount:pendingBatchPaymentAmount(account.state,batchId),enabled} : undefined);
        }
        receiptOffer=offers.get(batchId);
      }
      const delivery=order.delivery;
      return {
        id:order.id,status:order.status,parcelStage:parcelStageOf(order),cancelled:order.cancelled,payable:orderPayable(order),createdAt:order.createdAt,
        name:order.product.name,brand:order.product.brand,variant:order.variant,quantity:order.quantity,
        payment:order.payment?.status??null,paymentOnReceipt:order.payment?.onReceipt===true,deliverySpeed:order.quote.deliverySpeed??'express',...links(order),
        ...(delivery?{delivery:{recipient:delivery.recipient,phone:delivery.phone,region:delivery.region,city:delivery.city,address:delivery.address,postalCode:delivery.postalCode}}:{}),
        ...(review?{operatorConfirmedAt:review.operator_confirmed_at,request:requestReview(review)}:{}),
        ...(receiptOffer?{receiptOffer}:{}),
      };
    }).sort((a,b)=>b.createdAt-a.createdAt);
    const tickets=account.state.supportTickets.map(ticket=>({id:ticket.id,subject:ticket.subject,status:ticket.status,updatedAt:ticket.updatedAt,replies:ticket.replies.length})).sort((a,b)=>b.updatedAt-a.updatedAt);
    const recipients=(account.state.deliveryProfiles??[]).map(profile=>({recipient:profile.recipient,city:profile.city??'',phone:profile.phone??''}));
    const cart=account.state.cart.map(line=>({id:line.id,name:line.product.name,brand:line.product.brand,variant:line.variant,
      quantity:line.quantity,total:line.quote.total,selected:line.selected!==false,...links(line)}));
    const canDelete=primaryOperator&&account.id!==user.userId&&account.id!=='email:'+user.email.trim().toLowerCase();
    return json({customer:customerRow(account,status as 'active'|'review'|'blocked'),revision:account.revision,
      orders,tickets,notes,recipients,cart,activity,dialogs,telegram,canDelete,
      telegramUsername:support?account.state.launchContact?.telegramUsername:undefined,
      engagement:engagement?{...engagement,cartAdds:cartActivity?.cartAdds??0,
        lastAt:Math.max(engagement.lastAt??0,cartActivity?.lastAt??0)||null,
        products:crmEngagementProducts(engagement.products,lookup)}:null,
      language:account.state.communication.language});
  }
  if(section==='investor'){
    // The investor showcase: an anonymised snapshot (customers are c1, c2, …; no emails). `?investor=csv` exports the report for the chosen period and filters.
    const snapshot=await investorSnapshot();
    if(params.get('investor')==='csv'){
      const period=(investorPeriods.find(item=>item.id===params.get('period'))?.id??'12m');
      const filter={paidOnly:params.get('paid')==='1',excludeTest:params.get('test')!=='1'};
      const report=investorReport(snapshot,period,filter);
      await recordAudit(user,'investor.export','system',undefined,{period,...filter,orders:snapshot.orders.length});
      return csv(investorCsv(report),`atlas-investor-${period}-${new Date().toISOString().slice(0,10)}.csv`);
    }
    return json({investor:snapshot});
  }
  return json({system:await systemStatus()});
}

/**
 * The operator queue without whole customer documents (lib/market/operator-queue-server.ts), for the same
 * `operations.read` right as the full response: ?queue=1&tab=&q=&cursor=&limit= gives one page, ?queue=1&order=ID
 * the page with one order (a link to it), ?queue=counts only the tab counts.
 */
async function queueSection(request:Request,access:Awaited<ReturnType<typeof accessFor>>){
  const params=new URL(request.url).searchParams;
  if(!params.has('queue'))return null;
  if(params.get('queue')==='counts')return json({counts:await operatorQueueCounts(database())});
  const tabParam=params.get('tab');
  const tab=tabParam==='all'?'all':(operatorQueueTabs as readonly string[]).includes(tabParam??'')?tabParam as OperatorQueueTab:'active';
  const order=params.get('order')?.slice(0,120)||undefined;
  const stage=params.get('stage');
  const task=operatorQueueTasks.find(item=>item===params.get('task'));
  const sort=params.get('sort')==='oldest'?'oldest':'newest';
  return json(await operatorQueue(database(),{tab,stage:stage&&/^[0-7]$/.test(stage)?Number(stage):undefined,task,sort,q:params.get('q')?.slice(0,200)??'',cursor:params.get('cursor'),limit:Number(params.get('limit')??'')||undefined,order,allowTelegram:hasPermission(access,'support.reply')}));
}

/** Any active staff member (or the administrator); the caller checks the finer permission on `access`. */
async function requireOperator() {
  const user = await identity();
  const access = await accessFor(user);
  if (!hasStaffAccess(access)) throw new HttpError(403, 'err_15');
  return { user, access };
}

export async function GET(request:Request) {
  try {
    const {user,access}=await requireOperator();
    assertPermission(access,'operations.read');
    const can=(permission:Permission)=>hasPermission(access,permission);
    if(new URL(request.url).searchParams.get("overview")==="1")return json(await dashboardFor(can));
    if(operator(user.email))await ensurePrimaryOperator(user);
    const queue=await queueSection(request,access);
    if(queue)return queue;
    const section=await querySection(request,user,access);
    if(section)return section;
    // Each section only for the matching right; empty values keep the response shape for every client.
    const [accounts, settings, staff, audit, health, customerStatuses, errors, vitals] = await Promise.all([
      operatorAccounts(),
      pricingAndPolicy(),
      can('staff.manage')?staffMembers():[],
      can('audit.read')?auditEvents():[],
      operationalHealth(),
      operationalCustomers(),
      can('system.manage')?errorSummary():[],
      // Before migration 0007 is applied the table is missing; the dashboard then shows no field data.
      can('system.manage')?vitalsSummary().catch(() => null):null,
    ]);
    // Configuration the operator must fix in the hosting secrets; names only, never values.
    const setupWarnings = !can('system.manage')||env.ATLAS_AUTH_SECRET ? [] : ["Не задан секрет ATLAS_AUTH_SECRET: коды входа хранятся без секретной соли. Задайте его в секретах хостинга по AUTH_SETUP.md."];
    // The overview is computed here (thresholds from market_settings "admin"); attention items are cut to the viewer's rights.
    const {settings:adminSettings,dashboard}=await dashboardFor(can,accounts,settings.pricing,staff).catch(error=>{console.error('Admin dashboard failed',error);return {settings:null,dashboard:null}});
    const staffSignIns=can('staff.manage')&&staff.length?await staffLastSignIns(staff.map(member=>member.email)):{};
    return json({ accounts, pricing: settings.pricing, policy: settings.policy, staff, staffSignIns, audit, health, customerStatuses, errors, vitals, setupWarnings, dashboard, adminSettings, access:{operator:access.operator,role:access.role,permissions:access.permissions,primaryOperator:access.operator&&operator(user.email)} });
  } catch (error) {
    return failure(error,request);
  }
}

// After a write the screen gets fresh lists; the two reads are independent, so they go together.
const healthAndAudit=async()=>{const [health,audit]=await Promise.all([operationalHealth(),auditEvents()]);return {health,audit}};
const staffAndAudit=async()=>{const [staff,audit]=await Promise.all([staffMembers(),auditEvents()]);return {staff,audit}};
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const {user,access} = await requireOperator();
    const payload = updateSchema.safeParse(await requestJson(request));
    if (!payload.success) throw new HttpError(400, 'err_16');
    // Every update kind needs its own right; actions are checked per action type below.
    if (payload.data.kind !== 'action') assertPermission(access, operationsKindPermissions[payload.data.kind]);
    if(payload.data.kind==='order-request-accept'){
      if(!canPerformAction(access,'advance'))throw new HttpError(403,'err_50');
      return await acceptOrderRequest(payload.data,user);
    }
    if(payload.data.kind==='passport-scans-purge'){const result=await purgePassportScans(500);await recordAudit(user,'passport.scans.purge','system',undefined,result);return json({...await healthAndAudit(),scans:result});}
    if(payload.data.kind==='projection-rebuild'){const count=await rebuildOperationalProjection();await recordAudit(user,'projection.rebuild','system',undefined,{accounts:count});return json(await healthAndAudit());}
    if(payload.data.kind==='customer-status'){if(!customerStatusAllowed(access,payload.data.status))throw new HttpError(403, 'err_51');await setCustomerStatus(payload.data.accountId,payload.data.status);await recordAudit(user,'customer.status','customer',payload.data.accountId,{status:payload.data.status});return json(await healthAndAudit());}
    if(payload.data.kind==='customer-note'){
      const note=await addCustomerNote(payload.data.accountId,payload.data.text,user);
      await recordAudit(user,'customer.note','customer',payload.data.accountId,{noteId:note.id,length:note.text.length});
      return json({note,notes:await customerNotes(payload.data.accountId)});
    }
    if(payload.data.kind==='staff-deactivate'){
      const refusal=staffDeactivationError({targetEmail:payload.data.email,actorEmail:user.email,operatorEmail:env.ATLAS_OPERATOR_EMAIL??null});
      if(refusal)throw new HttpError(403,refusal);
      const member=await disableStaffMember(payload.data.email);
      await recordAudit(user,'staff.deactivate','staff',member.email,{reason:payload.data.reason,previousRole:member.role});
      return json({member,...await staffAndAudit()});
    }
    if(payload.data.kind==='attention-dismissal'){
      if(!operator(user.email))throw new HttpError(403,'err_15');
      const {id,dismissed}=payload.data;
      const can=(permission:Permission)=>hasPermission(access,permission);
      const {dashboard}=await dashboardFor(can);
      const item=(dismissed?dashboard.attention:dashboard.dismissed).find(entry=>entry.id===id);
      if(item){
        await setAttentionDismissed(item,dismissed,user.userId);
        await recordAudit(user,dismissed?'attention.dismiss':'attention.restore','dashboard',undefined,{kind:item.kind});
      }
      return json({changed:!!item});
    }
    if(payload.data.kind==='admin-settings'){
      const next=await saveAdminSettings(payload.data.value,user);
      await recordAudit(user,'admin.settings','settings','admin',{attention:next.attention,version:next.version});
      return json({adminSettings:next,audit:await auditEvents()});
    }
    if(payload.data.kind==='checkout-intake'){
      if(!operator(user.email))throw new HttpError(403,'err_15');
      const {paused,expectedUpdatedAt}=payload.data;
      const orderIntake=await saveOrderIntake(database(),paused,expectedUpdatedAt,user);
      if(!orderIntake)throw new HttpError(409,'err_4');
      return json({orderIntake,audit:await auditEvents()});
    }
    if(payload.data.kind==='staff'){
      const isPrimary=operator(payload.data.value.email);
      const value=isPrimary?{...payload.data.value,role:'admin' as const,status:'active' as const}:payload.data.value;
      const member=await saveStaffMember(value);
      await recordAudit(user,'staff.update','staff',member.email,{role:member.role,status:member.status});
      return json({member,...await staffAndAudit()});
    }
    if (payload.data.kind === "fx-refresh") {
      const next = await refreshCbuFx().catch(() => null);
      if (!next) throw new HttpError(502, "Не удалось получить курс банка. Попробуйте позже или задайте курс вручную.");
      await recordAudit(user, "pricing.fx-refresh", "settings", "pricing", { version: next.version, fx: next.fx });
      return json({ pricing: next });
    }
    if (payload.data.kind === "pricing") {
      const now = Date.now();
      const current = (await pricingAndPolicy()).pricing;
      const next = normalizePricing(pricingSchema.parse({
        ...payload.data.value,
        // The Central Bank rate already read stays with the tariff; switching to a set rate keeps `fx` as entered.
        fxCbuRate: current.fxCbuRate,
        fxCbuDate: current.fxCbuDate,
        fxUpdatedAt: payload.data.value.fxSource === "cbu" ? current.fxUpdatedAt : now,
        revision: pricingRevision,
        version: `managed-${now}`,
        updatedAt: now,
        managedBy: user.email,
      }));
      try { validateServiceCatalog(next.serviceCatalog); }
      catch (error) { throw new HttpError(400, (error as Error).message); }
      await savePricing(next, user.userId);
      await recordAudit(user,'pricing.update','settings','pricing',{version:next.version});
      return json({ pricing: next });
    }
    if (payload.data.kind === "policy") {
      const now = Date.now();
      const next = policySchema.parse({ ...payload.data.value, version: `policy-${now}`, updatedAt: now, managedBy: user.email });
      await savePolicy(next, user.userId);
      await recordAudit(user,'policy.update','settings','policy',{version:next.version});
      return json({ policy: next });
    }
    const parsedAction = actionSchema.safeParse(payload.data.action);
    if (!parsedAction.success)
      throw new HttpError(400, 'err_17');
    // Customer-only actions are never operator actions (err_18); staff actions need the role's right (err_50).
    if (!operatorActionTypes.includes(parsedAction.data.type)) throw new HttpError(403, 'err_18');
    if (!canPerformAction(access, parsedAction.data.type)) throw new HttpError(403, 'err_50');
    const current = await storedAccount(payload.data.accountId);
    if (current.revision !== payload.data.revision) {
      const locale=requestLocale(request);
      return json(
        { error: locale==='ru'?"Заказ изменился. Очередь обновлена.":apiErrorMessage(409,locale), account: current },
        409,
      );
    }
    const action=parsedAction.data;
    const manual=action.type==='manual-payment-record'||action.type==='manual-extra-record'||action.type==='manual-payment-on-receipt'?action:null;
    if(manual){
      const order=current.state.orders.find(item=>item.id===manual.id);
      if(!order?.manualCheckout||!order.batchId||('batchId' in manual&&order.batchId!==manual.batchId))
        throw new HttpError(404,'err_6');
      if(!hasManualOrderReview(await orderRequest(current.id,order.batchId)))throw new HttpError(409,'err_103');
    }
    let next;
    try {
      const {pricing:currentPricing,policy:currentPolicy} = await pricingAndPolicy();
      next = applyAction(current.state, action, true, currentPricing, currentPolicy);
    } catch (error) {
      // A refusal with its own code (err_86: the stage already changed) is answered in the operator's language.
      if ((error as { code?: unknown }).code === 'err_86') throw new HttpError(400, 'err_86');
      throw new HttpError(400, (error as Error).message);
    }
    if((manual||action.type==='pickup-ready'||action.type==='parcel-set')&&next===current.state)return json({account:current});
    // The receipt agreement updates the account and its history. The other existing staff notices retain their delivery.
    const receiptTerms=action.type==='manual-payment-on-receipt';
    if (receiptTerms) await persist(current.id, next, current.revision, current.state);
    else await persist(current.id, next, current.revision, current.state, { notify: telegramNoticesLive(request), push: true });
    // Should a staff action ever cancel a checkout with a promo code before the purchase, its use goes back (as for the customer).
    const returning = promoReturns(current.state, next);
    if (returning.length) await returnPromoUses(database(), current.id, returning).catch((error) => console.error("Promo use return failed", error));
    const orderId='id' in action?String(action.id):undefined;
    const auditDetails=manual?{amount:manual.amount,...('batchId' in manual?{batchId:manual.batchId}:{}),...(receiptTerms?{enabled:action.enabled!==false}:{})}:{};
    await recordAudit(user,`order.${action.type}`,'order',orderId,{accountId:current.id,...auditDetails});
    return json({
      account: { ...current, state: next, revision: current.revision + 1 },
    });
  } catch (error) {
    return failure(error,request);
  }
}
