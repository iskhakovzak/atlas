import test from 'node:test';
import assert from 'node:assert/strict';
import {routeHarness} from './support/route-harness.mjs';
import {tariff} from '../lib/market/domain.ts';

const owner={userId:'email:owner@atlas.test',email:'owner@atlas.test',method:'email'};
const collection={id:'fixture',name:'Fixture',nameUz:'',nameEn:'',description:'',visible:true,position:0};

test('batch errors use one durable retry state across the browser and scheduler',async t=>{
 const h=routeHarness();
 t.after(()=>h.db.sqlite.close());
 const {runBatchStep,readBatch,startBatch,controlBatch}=await h.route('lib/market/catalog-batch-server.ts');
 const {runOneScheduledBatch}=await h.route('lib/market/catalog-batch-scheduler.ts');
 const urls=Array.from({length:11},(_,index)=>`fixture invalid link ${index}`);
 let clock=Date.now();
 t.mock.method(Date,'now',()=>clock);
 h.db.sqlite.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('pricing',?,?,?)")
  .run(JSON.stringify({...tariff,fxSource:'manual'}),clock,owner.userId);
 const insertCatalog=(collections,revision)=>{
  h.db.sqlite.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('catalog',?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
   .run(JSON.stringify({revision,entries:[],collections,bundledSyncDisabled:true}),clock,owner.userId);
 };
 insertCatalog([collection],1);
 const {id}=await startBatch(owner.userId,{urls,country:'США',collectionIds:[collection.id]},owner);
 insertCatalog([],2);
 const first=await runBatchStep(owner,id);
 assert.equal(first.failure,true);
 assert.equal(first.job.status,'running');
 assert.equal(first.job.leaseUntil,0);
 assert.equal(first.job.retryAt,clock+15_000);
 assert.match(first.job.message,/Подборка/);
 assert.deepEqual(first.job.results,[]);
 assert.equal((await runBatchStep(owner,id)).failure,undefined);
 assert.deepEqual(await runOneScheduledBatch(),{processed:0});
 clock+=15_000;
 await assert.rejects(runOneScheduledBatch,err=>err.status===503);
 const next=(await readBatch(owner.userId)).job;
 assert.equal(next.consecutiveErrors,2);
 assert.equal(next.retryAt,clock+30_000);
 clock+=30_000;
 const last=await runBatchStep(owner,id);
 assert.equal(last.job.status,'paused');
 assert.equal(last.job.consecutiveErrors,3);
 assert.deepEqual(last.job.urls,urls);
 assert.deepEqual(last.job.results,[]);
 assert.deepEqual(await runOneScheduledBatch(),{processed:0});

 insertCatalog([collection],3);
 const resumed=await controlBatch(owner.userId,id,true,owner);
 assert.equal(resumed.message,undefined);
 assert.equal(resumed.retryAt,undefined);
 assert.deepEqual(await runOneScheduledBatch(),{processed:10});
 assert.deepEqual(await runOneScheduledBatch(),{processed:1});
 const final=(await readBatch(owner.userId)).job;
 assert.equal(final.status,'completed');
 assert.equal(final.consecutiveErrors,undefined);
 assert.deepEqual(final.results.map(({url,status})=>({url,status})),urls.map(url=>({url,status:'failed'})));
});
