import test from 'node:test';
import assert from 'node:assert/strict';
import {createBatchStore} from '../lib/market/catalog-batch-store.ts';
import {DatabaseSync} from 'node:sqlite';
import {finalizeBatch,publicBatchJob} from '../lib/market/catalog-batch.ts';

function fakeD1(){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec('CREATE TABLE market_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL)');
 return {sqlite,prepare(sql){return {bind(...args){return {
  async first(){return sqlite.prepare(sql).get(...args)??null},
  async run(){const result=sqlite.prepare(sql).run(...args);return {meta:{changes:result.changes}}},
 }}}}};
}
const makeJob=(id)=>({id,status:'running',urls:['https://www.ebay.com/itm/12345678'],country:'USA',collectionIds:[],results:[],leaseUntil:0,updatedAt:0,principal:{email:'private@example.com',method:'email'}});
test('D1 CAS admits one creator, isolates owners and rejects stale updates',async()=>{
 const db=fakeD1(),store=createBatchStore(()=>db,()=>Error('too large'));
 assert.equal((await store.write('one',makeJob('one'),null)).id,'one');
 assert.equal(await store.write('one',makeJob('other'),null),undefined);
 assert.equal((await store.write('two',makeJob('two'),null)).id,'two');
 const one=await store.read('one'),two=await store.read('two');
 assert.equal(one.job.id,'one');assert.equal(two.job.id,'two');
 assert.equal((await store.write('one',{...one.job,leaseId:'first'},one.raw)).leaseId,'first');
 assert.equal(await store.write('one',{...one.job,leaseId:'second'},one.raw),undefined);
 assert.equal((await store.read('one')).job.leaseId,'first');
 db.sqlite.prepare('DELETE FROM market_settings WHERE key=?').run('catalog-batch:one');
 assert.equal(await store.write('one',one.job,one.raw),undefined,'a stale update must never recreate a deleted row');
 db.sqlite.close();
});
test('large diagnostics cannot prevent a bounded request from saving its last slice',async()=>{
 const db=fakeD1(),store=createBatchStore(()=>db,()=>Error('too large'));
 const urls=Array.from({length:500},(_,index)=>`https://www.ebay.com/itm/12345678?option=${'q'.repeat(337)}${index}`);
 const input={urls,country:'США',collectionIds:[]};
 assert.ok(Buffer.byteLength(JSON.stringify({revision:0,command:{kind:'batch-start',...input}}))<200_000);
 const outcome=(url,index)=>index%2===0
  ?{url,status:'saved',id:`find-fixture-${index}`,published:true,note:'Данные источника требуют проверки. '.repeat(12)}
  :{url,status:'failed',reason:'Проверьте ответ источника. «Данные» 📦 '.repeat(12),importFailureReason:'upstream'};
 const previous={...makeJob('large'),...input,results:urls.slice(0,490).map(outcome),leaseId:'lease'};
 await store.write('one',previous,null);
 const {raw,job}=await store.read('one');
 const final=finalizeBatch(job,urls.slice(490).map((url,index)=>outcome(url,index+490)),42);
 assert.ok(Buffer.byteLength(JSON.stringify(final))>500_000);
 const saved=await store.write('one',final,raw);
 const read=await store.read('one');
 assert.ok(Buffer.byteLength(read.raw)<=500_000);
 assert.equal(saved.status,'completed');
 assert.equal(JSON.stringify(saved),read.raw);
 assert.deepEqual(read.job.results.map(item=>item.url),urls);
 assert.deepEqual(read.job.results.map(({url,status,published,id,importFailureReason})=>({url,status,published,id,importFailureReason})),
  urls.map(outcome).map(({url,status,published,id,importFailureReason})=>({url,status,published,id,importFailureReason})));
 assert.match(read.job.results.at(-1).reason,/^Проверьте ответ источника.*…$/);
 db.sqlite.close();
});
test('server identity is stripped from browser-visible jobs',()=>{
 assert.equal('principal' in publicBatchJob(makeJob('one')),false);
});
