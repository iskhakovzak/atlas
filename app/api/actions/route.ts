import {actionSchema} from '@/lib/market/actions';
import {account,customerStatus,database,identity,operator,sameOrigin,persist,json,failure,HttpError,rateLimit,requestJson,pricingAndPolicy,deferBackground} from '@/lib/market/server';
import {apiErrorMessage,requestLocale,serverError} from '@/lib/market/i18n';
import {fetchProduct} from '@/lib/importer/fetch';
import {merchantRequest} from '@/lib/importer/worker-fetch';
import {recentCheckMs,withRecentImport} from '@/lib/market/cart-check';
import {codedActionError,editorialShippingFor,prepareAction,staleRevision,type EditorialShipping,type PreparedAction} from '@/lib/market/actions-server';
import {initialCatalog,synchronizeBundledCatalog,type CatalogDocument} from '@/lib/market/catalog-editor';
import {cleanPassportNumber,cleanPinfl,type Product,type State} from '@/lib/market/domain';
import {addCustomerLinkDraft,readStoredCatalogDocument} from '@/lib/market/catalog-server';
import {customerPromoUses,findPromo,reconcilePromoUses,returnPromoUses} from '@/lib/market/promo-store';
import {customerState} from '@/lib/market/customer-state';
import {promoReturnable,promoReturns,type PromoRule} from '@/lib/market/promo';
import {needsContactPhone} from '@/lib/market/launch-contact';
import {customerEvent, trackedCartEvent} from '@/lib/market/customer-activity';
import {orderIntakePausedCode,readOrderIntake} from '@/lib/market/order-intake';
/**
 * The catalog's delivery record for a product link, read once per request and only when an action needs it.
 * Read-only: the bundled cards are merged in memory, nothing is written. Without the stored catalog
 * (or when it cannot be read) the bundled cards and community deals still count.
 */
function editorialShippingLookup(){
  let document:Promise<CatalogDocument>|undefined;
  const load=async()=>{
    let stored:CatalogDocument|undefined;
    try{
      const row=await database().prepare("SELECT value FROM market_settings WHERE key='catalog'").first<{value:string}>();
      if(row)stored=await readStoredCatalogDocument(row.value);
    }catch(error){console.error('Catalog read for store delivery failed',error)}
    return synchronizeBundledCatalog(stored??initialCatalog()).document;
  };
  return async(product:Pick<Product,'sourceUrl'>):Promise<EditorialShipping|undefined>=>{
    if(!product.sourceUrl)return undefined;
    document??=load();
    return editorialShippingFor(await document,product.sourceUrl);
  };
}

function notifyCheckout(request:Request,accountId:string,batchId:string) {
  deferBackground(
    import('@/lib/market/telegram-commerce-server').then(({flushCheckoutTelegram})=>flushCheckoutTelegram(request,accountId,batchId)),
    'Telegram checkout alert failed',
  );
}

export async function POST(request:Request){try{
  sameOrigin(request);
  const user=await identity();
  const payload=await requestJson(request) as {action:unknown;revision:number};
  const parsed=actionSchema.safeParse(payload.action);
  if(!parsed.success)throw new HttpError(400, 'err_10');
  if(parsed.data.type==='manual-payment-record'||parsed.data.type==='manual-extra-record'||parsed.data.type==='manual-payment-on-receipt')throw new HttpError(403,'err_18');
  // Every action writes the account; adding to the cart and checking it also ask the stores through the proxy.
  const storeCheck=['cart-add','cart-add-many','cart-check','checkout'].includes(parsed.data.type);
  // Independent reads go out together with the limits: one wait instead of up to five in a row on every action.
  const identityAction=parsed.data.type==='identity-confirm'?parsed.data:undefined;
  // A checkout with a promo code: the stored code is read with the rest (migration 0017); a missing table reads as no code.
  // A code that works once per customer also brings this account's unreturned uses of it (migration 0018).
  const checkout=parsed.data.type==='checkout'?parsed.data:undefined;
  const promoCode=checkout?.promoCode;
  const readPromo=async(code:string):Promise<(PromoRule&{usedBatches?:string[]})|null>=>{
    const rule=await findPromo(database(),code);
    return rule?.oncePerCustomer?{...rule,usedBatches:await customerPromoUses(database(),rule.id,user.userId)}:rule;
  };
  // An older scan's id must be the caller's own; text-only details (13.10.2026) get an id assigned below.
  const [,,status,current,settings,owned,promoRead,intake]=await Promise.all([
    rateLimit(`${user.userId}:actions`,60,60_000),
    storeCheck?rateLimit(`${user.userId}:store-checks`,40,10*60_000,'err_39'):undefined,
    customerStatus(user.userId),account(user),pricingAndPolicy(),
    identityAction?.documentId?database().prepare('SELECT id FROM market_identity_documents WHERE id=? AND user_id=?').bind(identityAction.documentId,user.userId).first():undefined,
    promoCode?rateLimit(`${user.userId}:promo`,30,10*60_000).then(()=>readPromo(promoCode)).catch(error=>{if(error instanceof HttpError)throw error;console.error('Promo code read failed',error);return null}):undefined,
    checkout?readOrderIntake(database()):undefined,
  ]);
  if(status==='blocked')throw new HttpError(403, 'err_11');
  if(parsed.data.type==='checkout'&&needsContactPhone(user.method,current.state.launchContact?.phone))throw new HttpError(400,'err_100');
  // Approving a доплата on a prepaid order marks its invoice paid (domain.ts invoiceApprovedExtra): a payment like the rest.
  if(status==='review'&&['checkout','payment-demo','payment-demo-batch','extra-charge-pay','approve-extra','approve-customs-extra','approve-store-shipping-extra'].includes(parsed.data.type))throw new HttpError(403, 'err_12');
  if(identityAction){
    if(identityAction.documentId&&!owned)throw new HttpError(404, 'err_13');
    if(identityAction.recipientProfileId&&!current.state.deliveryProfiles.some(profile=>profile.id===identityAction.recipientProfileId))throw new HttpError(400, 'err_14');
  }
  // A reply may be lost after the order was saved. A retry receives the saved state, even with the earlier revision.
  if(checkout&&current.state.checkoutKeys.includes(checkout.key)){
    notifyCheckout(request,user.userId,checkout.key);
    return json({state:customerState(current.state),revision:current.revision});
  }
  if(intake?.paused)throw new HttpError(409,orderIntakePausedCode);
  if(staleRevision(payload.revision,current.revision)){const locale=requestLocale(request);return json({error:locale==='ru'?'Данные изменились. Проверьте обновлённый заказ и повторите действие.':apiErrorMessage(409,locale),state:customerState(current.state),revision:current.revision},409)}
  const promo=promoRead?.usedBatches
    ?await reconcilePromoUses(database(),promoRead,user.userId,promoRead.usedBatches,promoReturnable(current.state,promoRead.usedBatches))
    :promoRead;
  // Telegram order notices: the route checks the attached Telegram, tests the bot and records the consent itself.
  if(parsed.data.type==='telegram-notify'){
    const {toggleTelegramNotices}=await import('@/lib/market/telegram-notices-server');
    return await toggleTelegramNotices(request,user.userId,current,parsed.data);
  }
  // Passport details typed as text keep one id per recipient ("ID-…"), so a correction replaces the earlier entry.
  const action=identityAction&&!identityAction.documentId
    ?{...identityAction,documentId:(current.state.identityProfiles??[]).find(profile=>profile.recipientProfileId===identityAction.recipientProfileId&&profile.documentId.startsWith('ID-'))?.documentId??'ID-'+crypto.randomUUID()}
    :parsed.data;
  let next:State;
  let verifiedSource:PreparedAction['verifiedSource'];
  // Set when the cart was repriced (new store price, new tariff, a product to load again): the new cart is
  // saved and shown, and the action itself is refused, so an old total never passes unnoticed.
  let refusal:string|undefined;
  try{
    const {pricing,policy}=settings,now=Date.now();
    const live=(url:string)=>fetchProduct(url,merchantRequest);
    // Adding to the cart right after the card loaded reuses the store answer /api/import stored in the last 2 minutes.
    const source=parsed.data.type==='cart-add'||parsed.data.type==='cart-add-many'
      ?withRecentImport(live,async(url,since)=>{const row=await database().prepare('SELECT payload,updated_at FROM market_import_cache WHERE url=? AND updated_at>?').bind(url,since).first<{payload:string;updated_at:number}>();return row?{payload:row.payload,updatedAt:row.updated_at}:undefined},now,recentCheckMs)
      :{fetchProduct:live,snapshotAt:undefined};
    ({next,refusal,verifiedSource}=await prepareAction(current.state,action,{fetchProduct:source.fetchProduct,snapshotAt:source.snapshotAt,pricing,policy,operator:operator(user.email),now,recentCheckMs,editorialShipping:editorialShippingLookup(),promo,manualCheckout:true}));
  }catch(e){
    if(e instanceof HttpError)throw e;
    const coded=codedActionError(e);
    if(coded)throw new HttpError(coded.status,coded.code);
    // Domain refusals are Russian sentences written for the customer; anything else (a TypeError, a Zod report) is a
    // fault: failure() logs it and answers with the generic message instead of showing its internals.
    const message=e instanceof Error?e.message.trim():'';
    if(message&&/[А-Яа-яЁё]/.test(message))throw new HttpError(400,message.slice(0,500));
    throw e;
  }
  // The promo code's use is counted only for a checkout that places its orders now (not a repeated key, not a refusal):
  // The use, its record and the canonical account CAS commit in one transaction, so a crash cannot orphan a use.
  const placedBatch=action.type==='checkout'&&!refusal&&promo?next.orders.filter(order=>order.batchId===action.key&&order.promo):[];
  const use=placedBatch.length&&promo&&action.type==='checkout'?{rule:promo,userId:user.userId,batchId:action.key,orderIds:placedBatch.map(order=>order.id),discount:placedBatch.reduce((sum,order)=>sum+(order.quote.promoDiscount??0),0)}:null;
  await persist(user.userId,next,current.revision,current.state,{promoUse:use,newCheckout:action.type==='checkout'&&!refusal});
  if(action.type==='checkout'&&!refusal)notifyCheckout(request,user.userId,action.key);
  // A checkout with a code whose orders are now all cancelled before the purchase gives its use back, once (owner,
  // 2 November 2026). The cancel is already saved; a failed return is made good at the customer's next use of a code.
  const returning=promoReturns(current.state,next);
  if(returning.length)await returnPromoUses(database(),user.userId,returning).catch(error=>console.error('Promo use return failed',error));
  if(refusal)return json({error:serverError(requestLocale(request),refusal),errorCode:refusal,state:customerState(next),revision:current.revision+1},409);
  const event=trackedCartEvent(action.type);
  if(event)deferBackground(customerEvent(database(),user.userId,event,null,Date.now()),'Customer activity write failed');
  const addedProduct=parsed.data.type==='cart-add'?parsed.data.product:parsed.data.type==='cart-add-many'?parsed.data.items[0].product:undefined;
  if(addedProduct?.sourceUrl&&verifiedSource){
    deferBackground(addCustomerLinkDraft(addedProduct,verifiedSource,user),'Customer catalog draft sync failed');
  }
  if(action.type==='identity-confirm'&&action.documentId){
    // The full series, number and PINFL stay as text in the owner's document row (not in the account JSON, which holds the last digits).
    const documentId=action.documentId,confirmed=next.identityProfiles?.find(profile=>profile.documentId===documentId)??next.identityProfile;
    const data=JSON.stringify({...confirmed,passportNumber:cleanPassportNumber(action.passportNumber),...(action.pinfl?.trim()?{pinfl:cleanPinfl(action.pinfl)}:{})}),now=Date.now();
    await (documentId.startsWith('ID-')
      ?database().prepare("INSERT INTO market_identity_documents (id,user_id,object_key,filename,content_type,size,status,confirmed_data,created_at,updated_at) VALUES (?,?,'','passport-text','text/plain',0,'confirmed',?,?,?) ON CONFLICT(id) DO UPDATE SET confirmed_data=excluded.confirmed_data,status='confirmed',updated_at=excluded.updated_at WHERE market_identity_documents.user_id=excluded.user_id").bind(documentId,user.userId,data,now,now)
      :database().prepare('UPDATE market_identity_documents SET status=?, confirmed_data=?, updated_at=? WHERE id=? AND user_id=?').bind('confirmed',data,now,documentId,user.userId)).run();
  }
  if(action.type==='delivery-profile-remove'||action.type==='identity-clear'){
    // The removed recipient's or passport's full details leave D1 too, not only the account JSON (lib/market/identity-documents.ts).
    const {droppedIdentityDocuments,forgetIdentityDocuments}=await import('@/lib/market/identity-documents');
    const gone=[...droppedIdentityDocuments(current.state,next),...(action.type==='identity-clear'?[action.documentId]:[])];
    await forgetIdentityDocuments(database(),user.userId,gone).catch(error=>console.error('Passport details not removed',error));
  }
  if(parsed.data.type==='consent-accept'){
    // Proof of consent outside the account document (migration 0004); kept, pseudonymised, after the account is deleted.
    const consent=parsed.data,acceptedAt=Date.now(),db=database();
    const rows=consent.documents.map(key=>db.prepare('INSERT OR IGNORE INTO market_legal_consents (id,customer_id,document_key,document_version,accepted_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(),user.userId,key,consent.version,acceptedAt));
    try{await db.batch(rows)}catch(error){console.error('Legal consent record failed',error)}
  }
  if(parsed.data.type==='cookie-consent'&&next.cookieConsent?.at!==current.state.cookieConsent?.at){
    // Proof of each optional-cookie choice, given or withdrawn (2 November 2026). The version column carries the
    // decision and its time, so turning a category off and on again leaves one row per change under the unique index.
    const choice=parsed.data,at=next.cookieConsent?.at??Date.now(),db=database();
    const rows=(['analytics','partners'] as const).map(category=>db.prepare('INSERT OR IGNORE INTO market_legal_consents (id,customer_id,document_key,document_version,accepted_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(),user.userId,`cookies-${category}`,`${choice.version}:${choice[category]?'granted':'withdrawn'}:${at}`,at));
    try{await db.batch(rows)}catch(error){console.error('Cookie consent record failed',error)}
  }
  return json({state:customerState(next),revision:current.revision+1})
}catch(e){return failure(e,request)}}
