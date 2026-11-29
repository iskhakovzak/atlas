import test from 'node:test';
import assert from 'node:assert/strict';
import {products,tariff,pricingSchema,quote,price,blank,parseState,addToCart,changeQuantity,cartSignature,checkoutCart as checkoutCore,advanceOrder,receiveOrder,approveExtra,cancelOrder,balanceOf,renewCart,validateSource,markNotificationsRead,confirmDemoPayment,updateCommunication,assignOrder,addStaffNote,setParcel,confirmIdentity,submitDeclarationPreview,clearIdentity,inspectWarehouseOrder,createChangeRequest,respondToChangeRequest,orderPayable,validateServiceCatalog,sendCustomerNotification,orderNeedsOperatorAttention,setCartDeliverySpeed,upgradePricing,serviceFeeForCountry} from '../lib/market/domain.ts';
import {actionSchema,applyAction} from '../lib/market/actions.ts';
import {defaultPolicy} from '../lib/market/policy.ts';
import {customsVersion} from '../lib/market/world.ts';
import {requestLocale,apiErrorMessage,importManualEntryMessage,serverError} from '../lib/market/i18n.ts';
const checkoutCart=(s,key,sig,balance,now)=>checkoutCore(s,key,sig,balance,now,customsVersion);
const prepare=()=>{let s=addToCart(blank(),products[0],'US 9',1000);s=checkoutCart(s,'purchase-1',cartSignature(s.cart),false,1001);return confirmDemoPayment(s,s.orders[0].id,1002)};
const warehouse=()=>{let s=prepare();const id=s.orders[0].id;s=advanceOrder(s,id,0);s=advanceOrder(s,id,1);return inspectWarehouseOrder(s,id,{condition:'ok',quantityReceived:1,notes:'',services:['photo'],packageGroup:'BOX-1'},1200)};
test('operator attention includes warehouse exceptions but ignores cancelled orders',()=>{
 const order=prepare().orders[0];
 assert.equal(orderNeedsOperatorAttention(order),false);
 assert.equal(orderNeedsOperatorAttention({...order,warehouseInspection:{condition:'damaged',quantityReceived:1,notes:'box damaged',services:[]}}),true);
 assert.equal(orderNeedsOperatorAttention({...order,warehouseInspection:{condition:'mismatch',quantityReceived:0,notes:'missing',services:[]}}),true);
 assert.equal(orderNeedsOperatorAttention({...order,cancelled:true,warehouseInspection:{condition:'damaged',quantityReceived:1,notes:'box damaged',services:[]}}),false);
});
test('order-linked notifications are operator-only and stay in the customer account',()=>{
 const state=prepare(),orderId=state.orders[0].id;
 const action=actionSchema.parse({type:'customer-notification',id:orderId,title:'Обновление заказа',message:'Проверка завершена.'});
 const next=applyAction(state,action,true);
 assert.equal(next.notifications[0].orderId,orderId);
 assert.equal(next.notifications[0].title,'Обновление заказа');
 assert.equal(next.notifications[0].read,false);
 assert.throws(()=>applyAction(state,action,false),/Доступно только оператору/);
 assert.throws(()=>applyAction(state,{...action,id:'missing'},true),/Заказ не найден/);
 assert.equal(actionSchema.safeParse({...action,message:'x'.repeat(301)}).success,false);
});
test('API errors use the validated locale cookie and localize fallback copy',()=>{
  const request=(headers={})=>new Request('https://atlas.example/api/actions',{headers});
  assert.equal(requestLocale(request({'cookie':'atlas-language=uz','accept-language':'en-US,en;q=0.9'})),'uz');
  assert.equal(requestLocale(request({'cookie':'atlas-language=xx','accept-language':'en-US,en;q=0.9,ru;q=0.4'})),'en');
  assert.equal(requestLocale(request({'accept-language':'uz-Latn-UZ,ru;q=0.8'})),'uz');
  // Uzbek is the site default when nothing else matches.
  assert.equal(requestLocale(request({'cookie':'atlas-language=xx'})),'uz');
  assert.equal(requestLocale(request({'accept-language':'de-DE,fr;q=0.8'})),'uz');
  assert.equal(requestLocale(request({'accept-language':'ru-RU,ru;q=0.9,en;q=0.8'})),'ru');
  assert.equal(apiErrorMessage(403,'en'),'You don’t have access to this action.');
  assert.equal(apiErrorMessage(503,'uz'),'So‘rov bajarilmadi. Qayta urinib ko‘ring.');
  assert.equal(importManualEntryMessage('ru').includes('Повторите загрузку'),true);
  assert.equal(importManualEntryMessage('uz').includes('qayta yuklang'),true);
  assert.equal(importManualEntryMessage('en').includes('Retry later'),true);
  assert.equal(serverError('uz','err_1'),'Davom etish uchun tizimga kiring.');
  assert.match(serverError('en','err_unknown'),/request could not be completed/i);
});
test('pricing uses full delivered totals and validated quantities',()=>{
const p=price(99,2.1,2);assert.equal(p.total,p.merchandise+p.service+p.shipping+p.reserve);assert.equal(p.weight,4.2);assert.throws(()=>price(99,2.1,0));assert.throws(()=>price(99,2.1,11));assert.throws(()=>price(NaN,2));assert.throws(()=>price(1,Infinity));
assert.equal(price(10,.4).weight,1);assert.equal(price(10,.4).shipping,tariff.perKg);
const configured=price(100,1,1,5,{...tariff,buyoutFee:.03,conversionFee:.02,deliveryMargin:.1,optionalServices:7000});assert.equal(configured.shipping,tariff.perKg);assert.equal(configured.deliveryMargin,tariff.perKg*.1);assert.equal(configured.total,configured.merchandise+configured.service+configured.buyout+configured.conversion+configured.shipping+configured.deliveryMargin+configured.optionalServices+configured.reserve+configured.sourceShipping);
});
test('legacy state retains old orders and credits while adding cart defaults',()=>{
const q=quote(99,2.1,1000);delete q.perKg;delete q.divisor;
const old={orders:[{id:'OLD',product:products[0],variant:'US 9',quote:q,status:0,createdAt:1000,history:[]}],entries:[{id:'e',orderId:'OLD',at:1000,amount:100000,debit:'shipping-reserve',credit:'customer-credit',description:'Возврат'}]};
const migrated=parseState(JSON.stringify(old));assert.equal(migrated.orders[0].id,'OLD');assert.equal(migrated.orders[0].quantity,1);assert.equal(balanceOf(migrated),100000);assert.deepEqual(migrated.cart,[]);assert.throws(()=>parseState('{bad'));assert.throws(()=>parseState(JSON.stringify({orders:[{}],entries:[]})));
});
test('cart merges the same variant, separates variants and preserves source URL',()=>{
let s=addToCart(blank(),products[0],'US 9',1000);s=addToCart(s,products[0],'US 9',1000);s=addToCart(s,products[0],'US 8',1000);assert.equal(s.cart.length,2);assert.equal(s.cart[0].quantity,2);
assert.throws(()=>changeQuantity(s,s.cart[0].id,11));
const p={...products[1],id:'source',sourceUrl:'https://example.com/product',shippingKnown:true};s=addToCart(s,p,p.variants[0],1000);s=checkoutCart(s,'multi',cartSignature(s.cart),false,1001);assert.equal(s.orders.length,3);assert.equal(s.orders[2].product.sourceUrl,p.sourceUrl);
});
test('checkout rejects expired or changed quotes and is idempotent',()=>{
let s=addToCart(blank(),products[0],'US 9',1000);const sig=cartSignature(s.cart);assert.throws(()=>checkoutCart(s,'a',sig,false,901000));const changed=changeQuantity(s,s.cart[0].id,2,1001);assert.throws(()=>checkoutCart(changed,'a',sig,false,1002));
s=renewCart(s,2000);s=checkoutCart(s,'a',cartSignature(s.cart),false,2001);assert.equal(s.cart.length,0);assert.equal(checkoutCart(s,'a',sig,false,2002).orders.length,1);
});
test('settlement keeps quote immutable, refunds once and holds its original tariff',()=>{
let s=warehouse();const id=s.orders[0].id;const original=JSON.stringify(s.orders[0].quote);const previous=tariff.perKg;tariff.perKg=250000;
try{s=receiveOrder(s,id,[1.8,30,20,15]);const q=JSON.parse(original);const shipping=Math.ceil(1.8*q.perKg);assert.equal(s.orders[0].settlement.shipping,shipping);const refund=q.shipping+q.reserve-shipping;assert.ok(refund>0);assert.equal(balanceOf(s),refund);assert.equal(JSON.stringify(s.orders[0].quote),original);const again=receiveOrder(s,id,[1.8,30,20,15]);assert.equal(again.entries.length,2);assert.equal(balanceOf(again),refund)}finally{tariff.perKg=previous}
});
test('dimensional weight dominates and extra payment blocks shipment until approved',()=>{
let s=warehouse();const id=s.orders[0].id;s=receiveOrder(s,id,[1,50,50,50]);assert.equal(s.orders[0].settlement.chargeableWeight,25);assert.equal(balanceOf(s),0);assert.throws(()=>advanceOrder(s,id,3));assert.throws(()=>approveExtra(s,id,1));
s=approveExtra(s,id,s.orders[0].settlement.extra);s=setParcel(s,id,'Atlas Cargo','ATLAS-001','WH-TAS-01');s=advanceOrder(s,id,3);assert.equal(s.orders[0].status,4);assert.throws(()=>advanceOrder(s,id,3));s=advanceOrder(s,id,4);s=advanceOrder(s,id,5);s=advanceOrder(s,id,6);assert.equal(s.orders[0].status,5);assert.throws(()=>advanceOrder(s,id,7));
});
test('cancel returns full simulated payment once and credits fund future orders',()=>{
let s=prepare();const id=s.orders[0].id,full=s.orders[0].quote.total;s=cancelOrder(s,id);assert.equal(balanceOf(s),full);s=cancelOrder(s,id);assert.equal(s.entries.length,2);assert.equal(s.orders[0].payment.status,'refunded');assert.throws(()=>advanceOrder(s,id,0));s=addToCart(s,products[2],products[2].variants[0],2000);s=checkoutCart(s,'next',cartSignature(s.cart),true,2001);const next=s.orders[0];assert.equal(next.balanceUsed,next.quote.total);assert.equal(balanceOf(s),full-next.quote.total);s=cancelOrder(s,next.id);assert.equal(balanceOf(s),full);
let purchased=prepare();purchased=advanceOrder(purchased,purchased.orders[0].id,0);assert.throws(()=>cancelOrder(purchased,purchased.orders[0].id));
});
test('URLs reject unsafe schemes and credential-bearing source links',()=>{
assert.equal(validateSource('https://www.example.com/product'),'https://www.example.com/product');for(const url of ['javascript:alert(1)','http://example.com/x','https://user:pass@example.com/x','https://127.0.0.1/x','text'])assert.throws(()=>validateSource(url));
});
test('managed pricing affects new quotes while old orders stay immutable',()=>{
const managed={...tariff,fx:13000,perKg:100000,version:'managed-test',updatedAt:2000};let state=addToCart(blank(),products[0],'US 9',1000,managed);assert.equal(state.cart[0].quote.tariffVersion,'managed-test');assert.equal(state.cart[0].quote.fx,13000);state=checkoutCore(state,'managed',cartSignature(state.cart),false,1001,customsVersion,undefined,undefined,undefined,managed);const original=JSON.stringify(state.orders[0].quote);managed.fx=14000;assert.equal(JSON.stringify(state.orders[0].quote),original);
});
test('dispatch-country service overrides affect new quote lines and old pricing records inherit base rates',()=>{
const legacy=pricingSchema.parse({...tariff,countryOverrides:undefined});assert.deepEqual(legacy.countryOverrides,{});
const managed={...tariff,perKg:90000,margin:.12,countryOverrides:{'США':{margin:.2,buyoutFee:.03,conversionFee:.01,deliveryMargin:.05,perKg:120000,reserve:.1,optionalServices:5000}}};
// The soum-per-kg override is an express rate: the line is switched to express to read it.
const us=setCartDeliverySpeed(addToCart(blank(),products[0],products[0].variants[0],1000,managed),'express',1000,managed).cart[0].quote;
assert.equal(us.service,Math.round(us.merchandise*.2));assert.equal(us.buyout,Math.round(us.merchandise*.03));assert.equal(us.conversion,Math.round(us.merchandise*.01));assert.equal(us.shipping,Math.ceil(us.weight*120000));assert.equal(us.reserve,Math.ceil(us.shipping*.1));assert.equal(us.deliveryMargin,Math.round(us.shipping*.05));assert.equal(us.optionalServices,5000);
const de=setCartDeliverySpeed(addToCart(blank(),products[1],products[1].variants[0],1001,managed),'express',1001,managed).cart[0].quote;
assert.equal(de.service,Math.round(de.merchandise*.12));assert.equal(de.shipping,90000);assert.equal(de.buyout,0);
});
test('warehouse service catalogue remains backward compatible and validates unsafe offers',()=>{
const legacy=pricingSchema.parse({...tariff,serviceCatalog:undefined});assert.ok(legacy.serviceCatalog.some(service=>service.id==='content-photo'));const insurance=legacy.serviceCatalog.find(service=>service.id==='shipping-insurance');assert.equal(insurance.enabled,true);assert.equal(insurance.requestStage,'checkout');assert.equal(insurance.pricingMode,'value-percent');
const oldCartItem={id:'old-cart',product:products[0],variant:'US 9',quantity:1,quote:quote(99,2.1,1000)};const restored=parseState(JSON.stringify({orders:[],entries:[],cart:[oldCartItem]}));assert.deepEqual(restored.cart[0].requestedServiceIds,[]);
assert.throws(()=>validateServiceCatalog([{...legacy.serviceCatalog.find(service=>service.id==='content-photo'),enabled:true,pricingMode:'fixed',feeUzs:0,feeUsd:undefined}]),/положительный базовый тариф/);
assert.doesNotThrow(()=>validateServiceCatalog(legacy.serviceCatalog));assert.throws(()=>validateServiceCatalog([{...insurance,valuePercent:0}]),/процент больше нуля/);assert.throws(()=>validateServiceCatalog([{...insurance,requestStage:'warehouse'}]),/только для посылки при оформлении/);
});
test('checkout charges a $5 cart service with the order and records it as paid, without blocking buyout',()=>{
// Owner, 29.11.2026: the contents photo is $5 at the Atlas rate, in the order total, computed by the server.
const selected=tariff.serviceCatalog.find(service=>service.id==='content-photo');assert.equal(selected.pricingMode,'fixed');assert.equal(selected.feeUsd,5);const config={...tariff,version:'services-1',serviceCatalog:[selected]};
const fee=Math.round(5*config.fx);
let state=addToCart(blank(),products[0],'US 9',1000,config);const before=cartSignature(state.cart),total=state.cart[0].quote.total;state=applyAction(state,{type:'cart-services',id:state.cart[0].id,serviceIds:[selected.id]},false,config);assert.notEqual(cartSignature(state.cart),before);assert.throws(()=>applyAction(state,{type:'cart-services',id:state.cart[0].id,serviceIds:['unknown-service']},false,config),/больше недоступна/);
assert.deepEqual(state.cart[0].quote.parcelServiceFees,[{id:'content-photo',amount:fee}]);assert.equal(state.cart[0].quote.total,total+fee);
// A browser that drops the fee from its line is refused: the server's amount is the one charged.
const tampered={...state,cart:state.cart.map(line=>({...line,quote:{...line.quote,total:line.quote.total-fee,parcelServiceFees:undefined}}))};assert.throws(()=>checkoutCore(tampered,'tampered',cartSignature(tampered.cart),false,1001,customsVersion,undefined,undefined,undefined,config),/Корзина пересчитана/);
state=checkoutCore(state,'services-cart',cartSignature(state.cart),false,1001,customsVersion,undefined,undefined,undefined,config);const order=state.orders[0];const request=order.warehouseServiceRequests[0];assert.equal(request.origin,'checkout');assert.equal(request.status,'approved');assert.equal(request.prepaid,true);assert.equal(request.quotedAmount,fee);assert.equal(request.feeUzs,fee);assert.deepEqual(order.quote.parcelServiceFees,[{id:'content-photo',amount:fee}]);assert.ok(order.history.some(entry=>entry.code==='parcel-services'));assert.equal(orderPayable(order),order.quote.total);state=confirmDemoPayment(state,order.id,1002);state=advanceOrder(state,order.id,0,1003);assert.equal(state.orders[0].status,1);
// The warehouse cannot do it: the operator declines it and the $5 goes back to the balance; the books follow.
state=advanceOrder(state,order.id,1,1004);state=inspectWarehouseOrder(state,order.id,{condition:'ok',quantityReceived:1,notes:'',services:[],packageGroup:''},1005);
const balance=balanceOf(state);state=applyAction(state,{type:'warehouse-service-decline',id:order.id,requestId:request.id,reason:'Склад не фотографирует содержимое'},true,config);
assert.equal(state.orders[0].warehouseServiceRequests[0].status,'declined');assert.equal(balanceOf(state),balance+fee);assert.ok(state.orders[0].history.some(entry=>entry.code==='service-declined'&&entry.params.refund===fee));
assert.throws(()=>applyAction(state,{type:'warehouse-service-decline',id:order.id,requestId:request.id,reason:'Ещё раз'},true,config),/уже обработан/);
state=receiveOrder(state,order.id,[1.8,30,20,15]);assert.equal(state.orders[0].status,3);
});
test('a $5 service done by the warehouse is marked completed; services are once per parcel and per photo',()=>{
const services=tariff.serviceCatalog.filter(service=>['content-photo','detailed-photos','extra-packing','fragile-handling'].includes(service.id));
assert.equal(services.length,4);for(const service of services){assert.equal(service.pricingMode,'fixed');assert.equal(service.feeUsd,5);assert.equal(service.requestStage,'checkout')}
const config={...tariff,serviceCatalog:services};const fee=Math.round(5*config.fx);
const nike={...products[0],sourceUrl:'https://www.nike.com/t/x',shippingKnown:true};
let state=addToCart(blank(),nike,'US 9',1000,config);state=addToCart(state,nike,'US 10',1000,config);
const ids=state.cart.map(line=>line.id);
state=applyAction(state,{type:'cart-services',id:ids[0],ids,serviceIds:['content-photo','detailed-photos','fragile-handling'],serviceUnits:{'detailed-photos':3}},false,config);
// One parcel of two sizes: the contents photo and the marking once, three extra photos — 5 × $5, split over the sizes.
const charged=state.cart.reduce((sum,line)=>sum+(line.quote.parcelServiceFees??[]).reduce((fees,item)=>fees+item.amount,0),0);
assert.equal(charged,fee*5);
state=checkoutCore(state,'parcel-services',cartSignature(state.cart),false,1001,customsVersion,undefined,undefined,undefined,config);
const requests=state.orders.flatMap(order=>order.warehouseServiceRequests??[]);assert.equal(requests.length,3);
assert.deepEqual(requests.map(request=>[request.serviceId,request.units,request.quotedAmount]).sort(),[['content-photo',1,fee],['detailed-photos',3,fee*3],['fragile-handling',1,fee]].sort());
assert.equal(state.orders.reduce((sum,order)=>sum+(order.quote.parcelServiceFees??[]).reduce((fees,item)=>fees+item.amount,0),0),fee*5);
const owner=state.orders.find(order=>order.warehouseServiceRequests?.length);let id=owner.id;
for(const order of state.orders){state=confirmDemoPayment(state,order.id,1002);state=advanceOrder(state,order.id,0,1003);state=advanceOrder(state,order.id,1,1004);state=inspectWarehouseOrder(state,order.id,{condition:'ok',quantityReceived:1,notes:'',services:[],packageGroup:''},1005)}
assert.throws(()=>receiveOrder(state,id,[1.8,30,20,15]),/завершите или отклоните/);
for(const request of state.orders.find(order=>order.id===id).warehouseServiceRequests)state=applyAction(state,{type:'warehouse-service-complete',id,requestId:request.id},true,config);
assert.ok(state.orders.find(order=>order.id===id).warehouseServiceRequests.every(request=>request.status==='completed'));
});
test('a pricing row saved before revision 9 gets the $5 parcel services once; a rate an operator set stays',()=>{
const quoted=tariff.serviceCatalog.map(service=>['content-photo','detailed-photos','extra-packing','fragile-handling'].includes(service.id)?{...service,pricingMode:'operator-quote',feeUsd:undefined}:service);
const own=quoted.map(service=>service.id==='fragile-handling'?{...service,pricingMode:'fixed',feeUzs:30000}:service);
const upgraded=upgradePricing(pricingSchema.parse({...tariff,revision:8,version:'saved',serviceCatalog:own}));
assert.equal(upgraded.revision,9);
for(const id of ['content-photo','detailed-photos','extra-packing'])assert.deepEqual([upgraded.serviceCatalog.find(service=>service.id===id).pricingMode,upgraded.serviceCatalog.find(service=>service.id===id).feeUsd],['fixed',5]);
assert.deepEqual([upgraded.serviceCatalog.find(service=>service.id==='fragile-handling').feeUzs,upgraded.serviceCatalog.find(service=>service.id==='fragile-handling').feeUsd],[30000,undefined]);
// Once upgraded, an operator's later "quote" choice is not undone.
const later=upgradePricing(pricingSchema.parse({...upgraded,serviceCatalog:quoted}));
assert.equal(later.serviceCatalog.find(service=>service.id==='content-photo').pricingMode,'operator-quote');
// The USD rate follows the Atlas rate; a country's soum price still wins.
const photo=tariff.serviceCatalog.find(service=>service.id==='content-photo');
assert.equal(serviceFeeForCountry(photo,'США',12_500),62_500);assert.equal(serviceFeeForCountry({...photo,countryPrices:{'США':70_000}},'США',12_500),70_000);
});
test('cart snapshots per-unit service quantities, country tariffs and recalculates the confirmation signature',()=>{
const photo={...tariff.serviceCatalog.find(service=>service.id==='detailed-photos'),requestStage:'checkout',unit:'photo',pricingMode:'fixed',feeUzs:5000,countryPrices:{'США':7000},enabled:true};const config={...tariff,serviceCatalog:[photo]};let state=addToCart(blank(),products[0],'US 9',1000,config);const id=state.cart[0].id;state=applyAction(state,{type:'cart-services',id,serviceIds:[photo.id],serviceUnits:{[photo.id]:4}},false,config);const fourPhotoSignature=cartSignature(state.cart);state=applyAction(state,{type:'cart-services',id,serviceIds:[photo.id],serviceUnits:{[photo.id]:3}},false,config);assert.notEqual(cartSignature(state.cart),fourPhotoSignature);state=applyAction(state,{type:'cart-services',id,serviceIds:[photo.id],serviceUnits:{[photo.id]:4}},false,config);state=checkoutCore(state,'per-unit-service',cartSignature(state.cart),false,1001,customsVersion,undefined,undefined,undefined,config);assert.equal(state.orders[0].warehouseServiceRequests[0].units,4);assert.equal(state.orders[0].warehouseServiceRequests[0].feeUzs,7000);assert.equal(orderPayable(state.orders[0]),state.orders[0].quote.total);
});
test('warehouse services require operator price confirmation, customer approval and operator completion',()=>{
const fixed={...tariff.serviceCatalog.find(service=>service.id==='detailed-photos'),id:'extra-photos',requestStage:'warehouse',pricingMode:'fixed',feeUzs:10000,countryPrices:{'США':15000},enabled:true};const config={...tariff,serviceCatalog:[fixed]};
let state=addToCart(blank(),products[0],'US 9',1000,config);state=checkoutCore(state,'warehouse-service',cartSignature(state.cart),false,1001,customsVersion,undefined,undefined,undefined,config);let id=state.orders[0].id;state=confirmDemoPayment(state,id,1002);state=advanceOrder(state,id,0,1003);state=advanceOrder(state,id,1,1004);state=inspectWarehouseOrder(state,id,{condition:'ok',quantityReceived:1,notes:'',services:[],packageGroup:''},1005);
state=applyAction(state,{type:'warehouse-service-request',id,serviceId:fixed.id,units:2},false,config);let request=state.orders[0].warehouseServiceRequests[0];assert.equal(request.status,'requested');assert.equal(request.units,2);assert.equal(request.feeUzs,15000);assert.equal(state.orders[0].changeRequests,undefined);assert.throws(()=>applyAction(state,{type:'warehouse-service-complete',id,requestId:request.id},false,config),/только оператору/);assert.throws(()=>receiveOrder(state,id,[1.8,30,20,15]),/завершите или отклоните/);
assert.throws(()=>applyAction(state,{type:'change-request-create',id,kind:'warehouse-service',title:'Дополнительные фото',reason:'Услуга согласована',warehouseServiceRequestId:request.id,amountDelta:29999},true,config),/не совпадает/);
state=applyAction(state,{type:'change-request-create',id,kind:'warehouse-service',title:'Дополнительные фото',reason:'Оператор проверил выполнимость и тариф',warehouseServiceRequestId:request.id,amountDelta:30000},true,config);request=state.orders[0].warehouseServiceRequests[0];assert.equal(request.status,'quoted');const change=state.orders[0].changeRequests[0];state=applyAction(state,{type:'change-request-respond',id,requestId:change.id,decision:'approved',expectedAmountDelta:30000},false,config);assert.equal(state.orders[0].warehouseServiceRequests[0].status,'approved');assert.equal(orderPayable(state.orders[0]),state.orders[0].quote.total+30000);
state=applyAction(state,{type:'warehouse-service-complete',id,requestId:request.id},true,config);assert.equal(state.orders[0].warehouseServiceRequests[0].status,'completed');state=receiveOrder(state,id,[1.8,30,20,15]);assert.equal(state.orders[0].status,3);
});
test('quote-only warehouse service can be declined before the parcel is weighed',()=>{
const offer={...tariff.serviceCatalog.find(service=>service.id==='visual-inspection'),enabled:true};const config={...tariff,serviceCatalog:[offer]};let state=addToCart(blank(),products[0],'US 9',1000,config);state=checkoutCore(state,'warehouse-quote',cartSignature(state.cart),false,1001,customsVersion,undefined,undefined,undefined,config);const id=state.orders[0].id;state=confirmDemoPayment(state,id,1002);state=advanceOrder(state,id,0,1003);state=advanceOrder(state,id,1,1004);state=inspectWarehouseOrder(state,id,{condition:'ok',quantityReceived:1,notes:'',services:[],packageGroup:''},1005);state=applyAction(state,{type:'warehouse-service-request',id,serviceId:offer.id,units:1},false,config);const serviceRequest=state.orders[0].warehouseServiceRequests[0];state=applyAction(state,{type:'change-request-create',id,kind:'warehouse-service',title:offer.title.ru,reason:'Оператор проверил возможность услуги',warehouseServiceRequestId:serviceRequest.id,amountDelta:40000},true,config);const change=state.orders[0].changeRequests[0];state=applyAction(state,{type:'change-request-respond',id,requestId:change.id,decision:'declined',expectedAmountDelta:40000},false,config);assert.equal(state.orders[0].warehouseServiceRequests[0].status,'declined');state=receiveOrder(state,id,[1.8,30,20,15]);assert.equal(state.orders[0].status,3);
});
test('special warehouse instructions are saved and unrelated approved fees cannot clear a warehouse issue',()=>{
const config={...tariff,serviceCatalog:tariff.serviceCatalog.map(service=>service.id==='special-request'?{...service,enabled:true}:service)};let state=addToCart(blank(),products[0],'US 9',1000,config);state=checkoutCore(state,'warehouse-note',cartSignature(state.cart),false,1001,customsVersion,undefined,undefined,undefined,config);const id=state.orders[0].id;state=confirmDemoPayment(state,id,1002);state=advanceOrder(state,id,0,1003);state=advanceOrder(state,id,1,1004);state=inspectWarehouseOrder(state,id,{condition:'damaged',quantityReceived:1,notes:'Коробка повреждена',services:[],packageGroup:''},1005);assert.throws(()=>applyAction(state,{type:'warehouse-service-request',id,serviceId:'special-request',units:1},false,config),/Опишите/);state=applyAction(state,{type:'warehouse-service-request',id,serviceId:'special-request',units:2,customerNote:'Проверьте застёжку и приложите крупные фото'},false,config);const serviceRequest=state.orders[0].warehouseServiceRequests.find(request=>request.serviceId==='special-request');assert.equal(serviceRequest.customerNote,'Проверьте застёжку и приложите крупные фото');state=applyAction(state,{type:'warehouse-service-decline',id,requestId:serviceRequest.id,reason:'Сначала устранить повреждение упаковки'},true,config);
state=applyAction(state,{type:'change-request-create',id,kind:'warehouse-service',title:'Доплата склада',reason:'Оператор проверил услугу',amountDelta:1000},true,config);let change=state.orders[0].changeRequests[0];state=applyAction(state,{type:'change-request-respond',id,requestId:change.id,decision:'approved',expectedAmountDelta:1000},false,config);assert.throws(()=>receiveOrder(state,id,[1.8,30,20,15]),/проблем/);
state=applyAction(state,{type:'change-request-create',id,kind:'substitution',title:'Замена повреждённого товара',reason:'Предлагаем равноценный товар',proposedValue:'Новая модель · чёрный цвет',resolvesWarehouseIssue:true,amountDelta:0},true,config);change=state.orders[0].changeRequests.at(-1);state=applyAction(state,{type:'change-request-respond',id,requestId:change.id,decision:'approved',expectedAmountDelta:0},false,config);state=receiveOrder(state,id,[1.8,30,20,15]);assert.equal(state.orders[0].status,3);
});
test('operator can report a warehouse service unavailable without charging or blocking weighing',()=>{
const offer={...tariff.serviceCatalog.find(service=>service.id==='repack'),enabled:true};const config={...tariff,serviceCatalog:[offer]};let state=addToCart(blank(),products[0],'US 9',1000,config);state=checkoutCore(state,'unavailable-service',cartSignature(state.cart),false,1001,customsVersion,undefined,undefined,undefined,config);const id=state.orders[0].id;state=confirmDemoPayment(state,id,1002);state=advanceOrder(state,id,0,1003);state=advanceOrder(state,id,1,1004);state=inspectWarehouseOrder(state,id,{condition:'ok',quantityReceived:1,notes:'',services:[],packageGroup:''},1005);state=applyAction(state,{type:'warehouse-service-request',id,serviceId:offer.id,units:1},false,config);const request=state.orders[0].warehouseServiceRequests[0];assert.throws(()=>applyAction(state,{type:'warehouse-service-decline',id,requestId:request.id,reason:'Нет доступа к складу'},false,config),/только оператору/);state=applyAction(state,{type:'warehouse-service-decline',id,requestId:request.id,reason:'Склад не выполняет этот вид упаковки'},true,config);assert.equal(state.orders[0].warehouseServiceRequests[0].status,'declined');assert.equal(orderPayable(state.orders[0]),state.orders[0].quote.total);state=receiveOrder(state,id,[1.8,30,20,15]);assert.equal(state.orders[0].status,3);
});
test('operator changes require an exact customer decision and preserve the original quote',()=>{
let s=prepare();const id=s.orders[0].id,original=JSON.stringify(s.orders[0].quote);s=createChangeRequest(s,id,{kind:'variant',title:'Другой размер',reason:'Выбранного размера нет',previousValue:'US 9',proposedValue:'US 10',amountDelta:25000},1300);const request=s.orders[0].changeRequests[0];
// The order carries the guarantee (on by default since 29.11.2026): the change pays its 3.9% too.
const delta=25000+Math.round(25000*0.039);assert.equal(request.amountDelta,delta);assert.throws(()=>advanceOrder(s,id,0));assert.throws(()=>respondToChangeRequest(s,id,request.id,'approved',1));s=respondToChangeRequest(s,id,request.id,'approved',delta,1400);assert.equal(s.orders[0].variant,'US 10');assert.equal(orderPayable(s.orders[0]),s.orders[0].quote.total+delta);assert.equal(JSON.stringify(s.orders[0].quote),original);
});
test('operator progress creates customer notifications that can be marked read',()=>{
let state=prepare();const id=state.orders[0].id;state=advanceOrder(state,id,0,3000);assert.equal(state.notifications.length,2);assert.equal(state.notifications[0].orderId,id);assert.equal(state.notifications[0].read,false);state=markNotificationsRead(state);assert.equal(state.notifications[0].read,true);
});
test('operator can add an internal-only in-app notification to one refund order',()=>{
 let state=prepare();const firstId=state.orders[0].id;
 state=addToCart(state,products[1],products[1].variants[0],1003);state=checkoutCart(state,'second-order',cartSignature(state.cart),false,1004);
 const selectedId=state.orders.find(order=>order.id!==firstId).id;
 state=cancelOrder(state,selectedId,1005);
 const deliveryCount=state.messageDeliveries.length,notificationCount=state.notifications.length;
 const action=actionSchema.parse({type:'customer-notification',id:selectedId,title:'  Возврат по заказу  ',message:'  Зачисление отражено во внутреннем балансе Atlas.  '});
 assert.throws(()=>applyAction(state,action,false),/только оператору/);
 state=applyAction(state,action,true);
 assert.equal(state.notifications.length,notificationCount+1);
 assert.equal(state.notifications[0].orderId,selectedId);
 assert.equal(state.notifications[0].title,'Возврат по заказу');
 assert.equal(state.notifications[0].message,'Зачисление отражено во внутреннем балансе Atlas.');
 assert.equal(state.notifications[0].read,false);
 assert.equal(state.messageDeliveries.length,deliveryCount,'manual notice must not prepare external email/SMS');
 assert.equal(state.orders.find(order=>order.id===selectedId).history.at(-1).text,'Оператор отправил уведомление в Atlas.');
 assert.equal(state.orders.find(order=>order.id===firstId).history.some(entry=>entry.text.includes('уведомление')),false);
 assert.throws(()=>actionSchema.parse({type:'customer-notification',id:selectedId,title:'x',message:'ok'}));
 assert.throws(()=>sendCustomerNotification(state,selectedId,'Refund','x'.repeat(301)));
});
test('pre-release checkout keeps delivery, payment, operations and message previews together',()=>{
const delivery={recipient:'Zakir',phone:'+998901234567',region:'Ташкент',city:'Ташкент',address:'ул. Амира Темура, 10',postalCode:'100000',comment:'Позвонить'};
let state=updateCommunication(blank(),{emailEnabled:true,smsEnabled:true,email:'zakir@example.com',phone:delivery.phone,language:'ru'});
state=addToCart(state,products[0],'US 9',1000);state=checkoutCore(state,'pre',cartSignature(state.cart),false,1001,customsVersion,delivery);const id=state.orders[0].id;
assert.equal(state.orders[0].delivery.city,'Ташкент');assert.equal(state.orders[0].payment.status,'pending');assert.throws(()=>advanceOrder(state,id,0));
state=confirmDemoPayment(state,id,1002);assert.equal(state.orders[0].payment.status,'paid');assert.equal(state.messageDeliveries.length,2);
state=assignOrder(state,id,'Закупки','Высокий',1003);state=addStaffNote(state,id,'Проверить размер','Оператор',1004);state=advanceOrder(state,id,0,1005);state=setParcel(state,id,'Atlas Cargo','ATLAS-001','WH-TAS-01',1006);
assert.equal(state.orders[0].assignment.priority,'Высокий');assert.equal(state.orders[0].staffNotes[0].text,'Проверить размер');assert.equal(state.orders[0].parcel.trackingNumber,'ATLAS-001');
});
test('confirmed passport data is masked and declaration is server-built from orders',()=>{
const delivery={recipient:'Anna Karimova',phone:'+998901234567',region:'Ташкент',city:'Ташкент',address:'ул. Навои, 10',postalCode:'100000',comment:''};
let state=addToCart(blank(),products[0],'US 9',1000);state=checkoutCore(state,'identity',cartSignature(state.cart),false,1001,customsVersion,delivery);const orderId=state.orders[0].id;
state=confirmIdentity(state,{documentId:'DOC-1',firstName:'ANNA',lastName:'KARIMOVA',birthDate:'1995-04-20',passportNumber:'AA1234567',nationality:'UZB'},Date.UTC(2026,8,10));
assert.equal(state.identityProfile.passportMasked,'•••• 4567');assert.equal(JSON.stringify(state).includes('AA1234567'),false);
 state=submitDeclarationPreview(state,[orderId],2001);assert.equal(state.declarations[0].lines[0].orderId,orderId);assert.equal(state.declarations[0].delivery.city,'Ташкент');assert.equal(state.declarations[0].status,'submitted-preview');assert.equal(state.notifications[0].title,'Черновик декларации подготовлен');
state=clearIdentity(state,'DOC-1');assert.equal(state.identityProfile,undefined);assert.throws(()=>submitDeclarationPreview(state,[orderId],2002));
});
test('managed restrictions reject blocked goods and oversized parties on the server',()=>{
const blocked={...defaultPolicy,blockedCategories:['Электроника']};assert.throws(()=>applyAction(blank(),{type:'cart-add',product:products[1],variant:products[1].variants[0]},false,tariff,blocked),/недоступна/);
let state=applyAction(blank(),{type:'cart-add',product:products[0],variant:products[0].variants[0]},false,tariff,{...defaultPolicy,maxCartLines:1});assert.throws(()=>applyAction(state,{type:'cart-add',product:products[2],variant:products[2].variants[0]},false,tariff,{...defaultPolicy,maxCartLines:1}),/до 1/);
assert.throws(()=>applyAction(blank(),{type:'cart-add',product:{...products[0],name:'Collectible weapon'},variant:products[0].variants[0]},false,tariff,defaultPolicy),/ручной проверки/);
});

test('a store discount is shown only when the "before" price is believable',async()=>{
  const {storeDiscount}=await import('../lib/market/domain.ts');
  assert.deepEqual(storeDiscount({usd:73.97,sourcePrice:73.97,sourceReferencePrice:125}),{was:125,percent:41});
  assert.equal(storeDiscount({usd:73.97,sourcePrice:73.97,sourceReferencePrice:73.97}),null);
  assert.equal(storeDiscount({usd:10,sourcePrice:10,sourceReferencePrice:500}),null,'more than ten times the price is not believable');
  assert.equal(storeDiscount({usd:10,sourcePrice:10}),null);
});

test('delivery days set in the admin override the built-in ones per region',async()=>{
  const {pricingSchema,tariff}=await import('../lib/market/domain.ts');
  const {deliveryDaysFor}=await import('../lib/market/site-content.ts');
  const pricing=pricingSchema.parse({...tariff,deliveryDays:{us:[4,8]}});
  assert.deepEqual(deliveryDaysFor(pricing,'us'),[4,8]);
  assert.deepEqual(deliveryDaysFor(pricing,'cn'),[7,9],'a region left out keeps the built-in days');
  assert.throws(()=>pricingSchema.parse({...tariff,deliveryDays:{us:[9,4]}}),'from must not be after to');
});
test('one product in several sizes: the shared note and services go to each of its lines in one action',()=>{
 const photo={...tariff.serviceCatalog.find(service=>service.id==='detailed-photos'),requestStage:'checkout',unit:'photo',pricingMode:'fixed',feeUzs:5000,enabled:true};const config={...tariff,serviceCatalog:[photo]};
 let state=addToCart(blank(),products[0],'US 9',1000,config);state=addToCart(state,products[0],'US 10',1000,config);state=addToCart(state,products[1],products[1].variants[0],1000,config);
 const [nine,ten,other]=state.cart;assert.notEqual(nine.id,ten.id);
 const note=actionSchema.parse({type:'cart-note',id:nine.id,ids:[nine.id,ten.id],note:'Без коробки'});
 state=applyAction(state,note,false,config);
 assert.deepEqual(state.cart.map(line=>line.note),['Без коробки','Без коробки',undefined]);
 const services=actionSchema.parse({type:'cart-services',id:nine.id,ids:[nine.id,ten.id],serviceIds:[photo.id],serviceUnits:{[photo.id]:3}});
 state=applyAction(state,services,false,config);
 for(const line of state.cart.slice(0,2)){assert.deepEqual(line.requestedServiceIds,[photo.id]);assert.equal(line.requestedServiceUnits[photo.id],3)}
 assert.deepEqual(state.cart[2].requestedServiceIds??[],[],'another product keeps its own choice');
 state=applyAction(state,actionSchema.parse({type:'cart-note',id:other.id,note:'Подарок'}),false,config);
 assert.equal(state.cart[2].note,'Подарок');assert.equal(state.cart[0].note,'Без коробки','one line without ids changes only itself');
 assert.throws(()=>applyAction(state,actionSchema.parse({type:'cart-note',id:nine.id,ids:[nine.id,'missing-line'],note:'x'}),false,config));
 assert.throws(()=>actionSchema.parse({type:'cart-note',id:nine.id,ids:[],note:'x'}),'ids, when sent, is not empty');
});
test('removing every option of one product is one action and one repricing; other lines stay',()=>{
 let state=addToCart(blank(),products[0],'US 9',1000);state=addToCart(state,products[0],'US 10',1000);state=addToCart(state,products[1],products[1].variants[0],1000);
 const [nine,ten,other]=state.cart;
 state=applyAction(state,actionSchema.parse({type:'cart-remove',id:nine.id,ids:[nine.id,ten.id]}),false);
 assert.deepEqual(state.cart.map(line=>line.id),[other.id]);
 state=applyAction(state,actionSchema.parse({type:'cart-remove',id:other.id}),false);
 assert.equal(state.cart.length,0,'a single remove without ids still works');
 assert.throws(()=>actionSchema.parse({type:'cart-remove',id:nine.id,ids:[]}),'ids, when sent, is not empty');
});
test('«Вернуть» restores the server copy of removed lines in place, priced again, and only for a short while',()=>{
 let state=addToCart(blank(),products[0],'US 9',1000);state=addToCart(state,products[0],'US 10',1000);state=addToCart(state,products[1],products[1].variants[0],1000);
 const [nine,ten,other]=state.cart,before=state.cart.map(line=>line.id);
 state=applyAction(state,actionSchema.parse({type:'cart-remove',id:nine.id,ids:[nine.id,ten.id]}),false);
 assert.deepEqual(state.cartRemoved.map(entry=>[entry.item.id,entry.index]),[[nine.id,0],[ten.id,1]]);
 const restored=applyAction(state,actionSchema.parse({type:'cart-restore',ids:[nine.id,ten.id]}),false);
 assert.deepEqual(restored.cart.map(line=>line.id),before,'the lines come back to their old places');
 assert.equal(restored.cartRemoved,undefined,'a restore is used once');
 assert.equal(restored.cart.find(line=>line.id===nine.id).variant,'US 9','the very line comes back, not one sent by the browser');
 assert.equal(applyAction(restored,actionSchema.parse({type:'cart-restore',ids:[nine.id]}),false).cart.length,3,'a second tap adds nothing');
 // Two removals in a row: the first toast still works.
 let twice=applyAction(state,actionSchema.parse({type:'cart-remove',id:other.id}),false);
 assert.equal(twice.cart.length,0);
 twice=applyAction(twice,actionSchema.parse({type:'cart-restore',ids:[nine.id,ten.id]}),false);
 assert.deepEqual(twice.cart.map(line=>line.id),[nine.id,ten.id]);assert.deepEqual(twice.cartRemoved.map(entry=>entry.item.id),[other.id]);
 const stale={...state,cartRemoved:state.cartRemoved.map(entry=>({...entry,at:Date.now()-61_000}))};
 assert.throws(()=>applyAction(stale,actionSchema.parse({type:'cart-restore',ids:[nine.id]}),false),error=>error.code==='err_85');
 assert.throws(()=>applyAction(blank(),actionSchema.parse({type:'cart-restore',ids:[nine.id]}),false),error=>error.code==='err_85','nothing removed, nothing to restore');
 assert.equal(parseState(JSON.stringify(state)).cartRemoved.length,2,'the copy survives the saved account JSON');
});
