import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {applyAutomaticCatalogImport,applyScheduledCatalogRefresh,catalogDocumentSchema,changeCatalog,dueCatalogEntries,importDraft,publicCatalog} from '../lib/market/catalog-editor.ts';
import {tariff} from '../lib/market/domain.ts';
import {encodeCatalogStorage} from '../lib/market/catalog-storage.ts';
const now=1770000000000;
const source=(extra={})=>({sourceUrl:'https://www.ebay.com/itm/123456789012?var=111111',title:'Adidas shoes',brand:'adidas',category:'Обувь',country:'США',currency:'USD',groupId:'123456789012',variantScope:'group',variantsComplete:true,image:'https://i.ebayimg.com/images/g/red/s-l1600.jpg',images:['https://i.ebayimg.com/images/g/red/s-l1600.jpg'],variants:[{id:'111111',label:'Red · 11',color:'Red',size:'11',available:true,availabilityKnown:true,price:25,image:'https://i.ebayimg.com/images/g/red/s-l1600.jpg',sourceUrl:'https://www.ebay.com/itm/123456789012?var=111111',productId:'123456789012',sellerId:'seller-a',offerId:'offer-red',colorId:'red',options:[{name:'Width',value:'Wide'}],images:['https://i.ebayimg.com/images/g/red/s-l1600.jpg']},{id:'222222',label:'Blue · 11',color:'Blue',size:'11',available:true,availabilityKnown:true,price:32,image:'https://i.ebayimg.com/images/g/blue/s-l1600.jpg'}],warnings:[],...extra});
const draft=(extra={})=>importDraft(source(extra),[],'США',now);
const document=()=>({revision:0,entries:[],collections:[]});
test('admin auto import publishes exact available prices and preserves options through SQLite persistence and public read',async()=>{
 const doc=document();const outcome=applyAutomaticCatalogImport(doc,draft(),now);assert.equal(outcome.published,true);
 assert.equal(doc.entries[0].published.price,25);assert.deepEqual(doc.entries[0].published.variants.map(v=>v.price),[25,32]);
 const sqlite=new DatabaseSync(':memory:');sqlite.exec('CREATE TABLE market_settings(key TEXT PRIMARY KEY,value TEXT,updated_at INTEGER,updated_by TEXT); CREATE TABLE market_audit_events(id TEXT,actor_id TEXT,actor_email TEXT,action TEXT,entity_type TEXT,entity_id TEXT,details TEXT,created_at INTEGER);');
 const reads={all:0,chunkFirst:0,maxChunkBinds:0};
 const statement=(sql,args=[])=>({bind:(...values)=>statement(sql,values),first:async()=>{if(sql==='SELECT value FROM market_settings WHERE key=?')reads.chunkFirst++;return sqlite.prepare(sql).get(...args)??null},all:async()=>{reads.all++;reads.maxChunkBinds=Math.max(reads.maxChunkBinds,args.length);assert.ok(args.length<=80,'bounded D1 chunk read parameters');return {results:sqlite.prepare(sql).all(...args)}},run:async()=>({meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}})});
 const db={prepare:sql=>statement(sql),batch:async statements=>{assert.ok(statements.length<=80,'bounded D1 batch');sqlite.exec('BEGIN');try{const results=[];for(const item of statements)results.push(await item.run());sqlite.exec('COMMIT');return results}catch(e){sqlite.exec('ROLLBACK');throw e}}};
 globalThis.__adminAutoTestDb=db;
 const stub='data:text/javascript,'+encodeURIComponent('export const database=()=>globalThis.__adminAutoTestDb; export const deferBackground=task=>{task.catch(()=>{})}; export class HttpError extends Error {constructor(status,message){super(message);this.status=status}}');
 const editorUrl=JSON.stringify(new URL('../lib/market/catalog-editor.ts',import.meta.url).href);
 // Customer signals live in their own tables (migration 0029); this fixture database has none, which reads as empty.
 const signals=(await readFile(new URL('../lib/market/catalog-signals-server.ts',import.meta.url),'utf8')).replace("'./server.ts'",JSON.stringify(stub)).replace("'./catalog-editor.ts'",editorUrl);
 let code=await readFile(new URL('../lib/market/catalog-server.ts',import.meta.url),'utf8');
 code=code.replace("'./server'",JSON.stringify(stub)).replace("'./catalog-editor'",editorUrl).replace("'./catalog-storage'",JSON.stringify(new URL('../lib/market/catalog-storage.ts',import.meta.url).href))
  .replace("'./catalog-signals-server'",JSON.stringify('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(signals))));
 // Store check records too (migration 0030): absent here, so every check rewrites the catalog as before.
 const checksUrl=JSON.stringify(new URL('../lib/market/catalog-checks.ts',import.meta.url).href);
 const checks=(await readFile(new URL('../lib/market/catalog-checks-server.ts',import.meta.url),'utf8')).replace("'./server.ts'",JSON.stringify(stub)).replace("'./catalog-checks.ts'",checksUrl);
 code=code.replace("'./catalog-checks'",checksUrl).replace("'./catalog-checks-server'",JSON.stringify('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(checks))));
 const server=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(code)));
 await server.persistCatalog(doc,null,{userId:'operator',email:'operator@example.test'},'catalog.import-batch');
 const read=await server.readCatalog();const persisted=read.document.entries.find(e=>e.id===outcome.id);assert.ok(persisted);
 const visible=publicCatalog({...doc,entries:[persisted]},tariff,now).products[0];assert.equal(visible.sourcePrice,25);assert.equal(visible.sourceGroupId,'123456789012');assert.equal(visible.sourceVariants[0].offerId,'offer-red');assert.deepEqual(visible.sourceVariants[0].options,[{name:'Width',value:'Wide'}]);assert.equal(visible.sourceVariants[1].price,32);
 await assert.rejects(server.persistCatalog(doc,'stale-value',{userId:'operator',email:'operator@example.test'},'catalog.import-batch'),e=>e.status===409);
 assert.equal(sqlite.prepare("SELECT count(*) AS count FROM market_audit_events WHERE action='catalog.import-batch'").get().count,1);
 const large={...read.document,revision:read.document.revision+1,entries:Array.from({length:600},(_,i)=>({...structuredClone(persisted),id:`large-${i}`,draft:{...persisted.draft,description:'Размер и цвет. '.repeat(30).trim()},published:{...persisted.published,description:'Published item. '.repeat(30).trim()}}))};
 assert.ok(Buffer.byteLength(JSON.stringify(large))>1_500_000);
 await server.persistCatalog(large,read.raw,{userId:'operator',email:'operator@example.test'},'catalog.capacity');
 const restored=await server.readCatalog();assert.deepEqual(restored.document.entries.find(e=>e.id==='large-599').draft,large.entries[599].draft);
 const head=sqlite.prepare("SELECT value FROM market_settings WHERE key='catalog'").get().value;assert.equal(JSON.parse(head).atlasCatalogStorage,'atlas.catalog.chunks.v1');
 const chunkCount=sqlite.prepare("SELECT COUNT(*) AS count FROM market_settings WHERE key LIKE 'catalog.chunk.%'").get().count;
 await assert.rejects(server.persistCatalog(doc,read.raw,{userId:'operator',email:'operator@example.test'},'catalog.capacity'),e=>e.status===409);
 await assert.rejects(server.persistCatalog(large,read.raw,{userId:'operator',email:'operator@example.test'},'catalog.capacity'),e=>e.status===409);
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM market_settings WHERE key LIKE 'catalog.chunk.%'").get().count,chunkCount,'losing staged chunks removed, live generations preserved');
 assert.equal(sqlite.prepare("SELECT value FROM market_settings WHERE key='catalog'").get().value,head);
 const oldKeys=JSON.parse(head).chunks;
 for(const key of oldKeys)sqlite.prepare('UPDATE market_settings SET updated_at=0 WHERE key=?').run(key);
 await server.persistCatalog({...large,revision:large.revision+1},head,{userId:'operator',email:'operator@example.test'},'catalog.retirement');
 for(const key of oldKeys)assert.ok(sqlite.prepare('SELECT updated_at FROM market_settings WHERE key=?').get(key).updated_at>Date.now()-60000,'old active generation receives a new retirement timestamp');
 assert.equal((await server.readStoredCatalogDocument(head)).entries.length,restored.document.entries.length,'in-flight old-head readers still work after replacement');
 // Legacy gzip snapshots remain readable and migrate without truncating entries on their next write.
 const legacyGzip=await encodeCatalogStorage(large);assert.ok(legacyGzip.startsWith('atlas.catalog.gzip.v1:'));
 sqlite.prepare("UPDATE market_settings SET value=? WHERE key='catalog'").run(legacyGzip);
 assert.equal((await server.readStoredCatalogDocument(legacyGzip)).entries.length,600);
 // Cleanup is bounded and never touches other setting namespaces, including the storefront job.
 sqlite.prepare('INSERT INTO market_settings VALUES (?,?,?,?)').run('catalog-sale:operator','keep',0,'test');
 for(let i=0;i<260;i++)sqlite.prepare('INSERT INTO market_settings VALUES (?,?,?,?)').run(`catalog.chunk.${'f'.repeat(32)}.${i}`,'{}',0,'test');
 await server.persistCatalog(large,legacyGzip,{userId:'operator',email:'operator@example.test'},'catalog.capacity');
 assert.equal(sqlite.prepare("SELECT value FROM market_settings WHERE key='catalog-sale:operator'").get().value,'keep');
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM market_settings WHERE updated_at=0 AND key LIKE 'catalog.chunk.%'").get().count,60,'a write removes at most 200 retired rows');
 assert.equal(await server.pruneRetiredCatalogChunks(Date.now(),5000),60,'the hourly pass removes the backlog');
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM market_settings WHERE updated_at=0 AND key LIKE 'catalog.chunk.%'").get().count,0);
 assert.equal((await server.readStoredCatalogDocument(sqlite.prepare("SELECT value FROM market_settings WHERE key='catalog'").get().value)).entries.length,600);
 assert.ok(reads.all>0,'manifest chunks are read with bounded multi-row SELECTs');assert.equal(reads.chunkFirst,0,'no D1 subrequest for every individual chunk');assert.ok(reads.maxChunkBinds<=80);
 sqlite.close();delete globalThis.__adminAutoTestDb;
});
test('an option the store lists without a stock answer is sold subject to stock (27 October 2026)',()=>{
 const doc=document(),outcome=applyAutomaticCatalogImport(doc,draft({variants:[{...source().variants[0],availabilityKnown:false}]}),now);
 assert.equal(outcome.published,true);assert.match(outcome.note,/уточним перед выкупом/);assert.equal(dueCatalogEntries(doc,now+3600001).length,1);
 // An explicit "sold out" still closes the option.
 const gone=document();assert.equal(applyAutomaticCatalogImport(gone,draft({variants:[{...source().variants[0],available:false,availabilityKnown:true}]}),now).published,false);
});
test('admin automatic imports without a confirmed price wait for retry and cannot be manually confirmed',()=>{
 for(const extra of [{variants:[{...source().variants[0],price:undefined}]}]){
 const doc=document(),outcome=applyAutomaticCatalogImport(doc,draft(extra),now);assert.equal(outcome.published,false);assert.ok(outcome.note);assert.equal(dueCatalogEntries(doc,now+3600001).length,1);assert.throws(()=>changeCatalog(doc,{kind:'confirm',ids:[outcome.id]},now+1));
 }
});
test('a new card whose options the store has not fully confirmed is published with a note and rechecked soon (27 October 2026)',()=>{
 for(const extra of [{variantsComplete:false},{variants:[{...source().variants[0],image:undefined,images:[]}]}]){
  const doc=document(),outcome=applyAutomaticCatalogImport(doc,draft(extra),now);
  assert.equal(outcome.published,true);assert.match(outcome.note,/уточняем у магазина/);assert.equal(dueCatalogEntries(doc,now+3600001).length,1);
 }
 // One option the store confirms is the whole product; an explicit "incomplete" from the store is still respected.
 const single=document();assert.equal(applyAutomaticCatalogImport(single,draft({variants:[source().variants[0]],variantsComplete:undefined}),now).note,undefined);
 const told=document();assert.match(applyAutomaticCatalogImport(told,draft({variants:[source().variants[0]],variantsComplete:false}),now).note,/уточняем/);
 // A crossed-out price needs the whole group.
 const sale=document();assert.equal(applyAutomaticCatalogImport(sale,draft({variantsComplete:false,price:25,referencePrice:50}),now).published,false);
});
test('admin automatic import excludes unavailable options and deduplicates exact group without erasing collections',()=>{
 const doc=document();doc.collections=[{id:'c',name:'Collection',nameEn:'',nameUz:'',description:'',visible:true,position:0}];
 const first=draft({variants:[...source().variants,{id:'gone',label:'Gone',available:false,availabilityKnown:true,price:1}]});first.collectionIds=['c'];applyAutomaticCatalogImport(doc,first,now);
 doc.entries[0].draft.description='Editorial';const next=draft({sourceUrl:'https://www.ebay.com/itm/123456789012?var=222222'});applyAutomaticCatalogImport(doc,next,now+1);
 assert.equal(doc.entries.length,1);assert.equal(doc.entries[0].published.variants.length,2);assert.equal(doc.entries[0].published.description,'Editorial');assert.deepEqual(doc.entries[0].published.collectionIds,['c']);
});
test('admin retry publishes recovered queued import while manual hide stays hidden',()=>{
 const doc=document(),result=applyAutomaticCatalogImport(doc,draft({variantsComplete:false}),now);
 const refreshed=applyScheduledCatalogRefresh(doc,result.id,draft(),now+3600001).document;assert.ok(refreshed.entries[0].published);assert.equal(refreshed.entries[0].queueState,'published');
 const hidden=changeCatalog(refreshed,{kind:'hide',ids:[result.id]},now+3600002);assert.equal(dueCatalogEntries(hidden,now+10*86400000).length,0);applyAutomaticCatalogImport(hidden,draft(),now+3600003);assert.equal(hidden.entries[0].published,undefined);
});
test('automatic evidence cannot be replaced by editor supplied stock and price',()=>{
 const doc=document(),result=applyAutomaticCatalogImport(doc,draft({variantsComplete:false}),now);const edited=changeCatalog(doc,{kind:'edit',id:result.id,draft:{...doc.entries[0].draft,variantsComplete:true,price:1,lastCheckError:undefined,description:'Allowed description'}},now+1);
 assert.equal(edited.entries[0].draft.variantsComplete,false);assert.equal(edited.entries[0].draft.price,25);assert.equal(edited.entries[0].draft.description,'Allowed description');
 // Publishing again publishes the store's evidence, never the editor's price.
 assert.equal(changeCatalog(edited,{kind:'publish',ids:[result.id]},now+2).entries[0].published.price,25);assert.doesNotThrow(()=>catalogDocumentSchema.parse(JSON.parse(JSON.stringify(edited))));
});
test('automatic reimport never replaces a published snapshot with a partial response and hides confirmed soldout',()=>{
 const doc=document();applyAutomaticCatalogImport(doc,draft(),now);const previous=structuredClone(doc.entries[0].published);
 applyAutomaticCatalogImport(doc,draft({variantsComplete:false,variants:[source().variants[0]]}),now+1);assert.deepEqual(doc.entries[0].published,previous);
 applyAutomaticCatalogImport(doc,draft({variants:source().variants.map(v=>({...v,available:false,quantity:0}))}),now+2);assert.equal(doc.entries[0].published,undefined);assert.equal(doc.entries[0].refresh.status,'sold-out');assert.ok(dueCatalogEntries(doc,now+3600003).length);
});
test('same URL refresh stays one entry after operator country edits and duplicate identities cannot publish',()=>{
 const doc=document();applyAutomaticCatalogImport(doc,draft(),now);doc.entries[0].draft.country='Испания';applyAutomaticCatalogImport(doc,draft(),now+1);assert.equal(doc.entries.length,1);
 const bad=document(),variant=source().variants[0];const result=applyAutomaticCatalogImport(bad,draft({variants:[variant,{...variant,label:'Other label'}]}),now);assert.equal(result.published,false);assert.match(result.note,/идентификаторы/);
});
test('excluded colors and sizes narrow a store-kept card at once and stay off after store refreshes (10.10.2026)',()=>{
 const doc=document(),{id}=applyAutomaticCatalogImport(doc,draft(),now),entry=doc.entries[0];
 assert.equal(entry.published.price,25);
 // The editor sends the card back with Red excluded (in another case); the store's variants are the server's, narrowed.
 const edited=changeCatalog(doc,{kind:'edit',id,draft:{...entry.draft,excludedOptions:{colors:[' red ','Red'],sizes:[]}}},now+1);
 const card=edited.entries[0];
 assert.deepEqual(card.draft.excludedOptions,{colors:['Red'],sizes:[]});
 assert.deepEqual(card.draft.variants.map(v=>v.color),['Blue']);
 assert.equal(card.draft.price,32);
 assert.deepEqual(card.published.variants.map(v=>v.color),['Blue']);
 assert.equal(card.published.price,32);
 assert.equal(card.autoManaged,true);
 // The next store refresh returns Red again: it stays off the card and the card stays published.
 const refreshed=applyScheduledCatalogRefresh(edited,id,draft(),now+2).document.entries[0];
 assert.deepEqual(refreshed.draft.variants.map(v=>v.color),['Blue']);
 assert.deepEqual(refreshed.published.variants.map(v=>v.color),['Blue']);
 assert.equal(refreshed.published.price,32);
 assert.deepEqual(refreshed.draft.excludedOptions,{colors:['Red'],sizes:[]});
 // Excluding every option is refused; taking an exclusion back returns it with the next store check.
 assert.throws(()=>changeCatalog(edited,{kind:'edit',id,draft:{...card.draft,excludedOptions:{colors:['Blue','Red'],sizes:[]}}},now+3),/хотя бы один/);
 const restored=changeCatalog(edited,{kind:'edit',id,draft:{...card.draft,excludedOptions:undefined}},now+3);
 assert.equal(restored.entries[0].draft.excludedOptions,undefined);
 const back=applyScheduledCatalogRefresh(restored,id,draft(),now+4).document.entries[0];
 assert.deepEqual(back.published.variants.map(v=>v.color).sort(),['Blue','Red']);
 assert.equal(back.published.price,25);
});
test('a size excluded on a hand-kept card is not brought back by a store recheck',()=>{
 const doc=document(),{id}=applyAutomaticCatalogImport(doc,draft(),now);
 const hidden=changeCatalog(doc,{kind:'hide',ids:[id]},now+1);
 const entry=hidden.entries[0];
 const edited=changeCatalog(hidden,{kind:'edit',id,draft:{...entry.draft,variants:entry.draft.variants.filter(v=>v.color!=='Blue'),excludedOptions:{colors:['Blue'],sizes:[]}}},now+2);
 assert.deepEqual(edited.entries[0].draft.variants.map(v=>v.color),['Red']);
 const refreshed=applyScheduledCatalogRefresh(edited,id,draft(),now+3).document.entries[0];
 assert.deepEqual(refreshed.draft.variants.map(v=>v.color),['Red']);
});


