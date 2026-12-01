"use client";
/* eslint-disable @next/next/no-img-element */
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {BadgeCheck,Check,ChevronDown,ExternalLink,EyeOff,FolderPlus,ImageIcon,Link2,Loader2,Package,RefreshCw,Send,Trash2} from 'lucide-react';
import {PasteButton} from '@/components/paste-button';
import type {CatalogBatchJob} from '@/lib/market/catalog-batch';
import {catalogQueueVerdict} from '@/lib/market/catalog-queue-verdict';
import {storeHost,storeReadability,type StoreHealth} from '@/lib/market/store-health';
import {useMarket} from '@/lib/market/store';
import {pickLocale} from '@/lib/market/uz-cyrl';
import {
  catalogCategories,catalogMaxCollections,catalogPublicationIssues,catalogRefreshDueAt,catalogRecheckBatches,
  cleanGeneratedCatalogDescription,dueCatalogEntries,isBundledCatalogEntry,isManualCatalogSource,isWatchedCatalogEntry,
  type CatalogCollection,type CatalogDocument,type CatalogDraft,type CatalogEntry,type CatalogRecheckOutcome,type CatalogRecheckPatch,
} from '@/lib/market/catalog-editor';
import {parseCatalogImportQueue,removeImportedCatalogLinks} from '@/lib/market/catalog-import-queue';
import {dedupeSafeImages,safeImage} from '@/lib/importer/extract';
import {isOrderableVariant} from '@/lib/importer/variant-normalization';
import {isEbayStorefrontLink,type CatalogSaleJob} from '@/lib/market/catalog-sale';
import {catalogAdminCopy} from './catalog-admin-copy';
import {Modal} from './modal';

type CatalogResult = {
  document?:CatalogDocument;
  recheckPatch?:CatalogRecheckPatch;
  batchJob?:CatalogBatchJob;
  saleJob?:CatalogSaleJob;
  storeHealth?:StoreHealth;
  published?:number;
  skipped?:string[];
  skippedIds?:string[];
  urls?:string[];
  recheckResults?:string[];
  recheckOutcomes?:CatalogRecheckOutcome[];
  refreshResult?:{selected:number;checked:number;available:number;soldOut:number;unknown:number;failed:number;skipped:number};
  error?:string;
};
type CatalogPanel = 'products'|'imports'|'collections';
type CatalogScope = 'queue'|'customer'|'published'|'previous'|'all';
type CatalogFilter = 'any'|'published'|'draft'|'attention'|'stale'|'noImage'|'noVariants'|'edited';
type BulkKind = 'publish'|'confirm'|'hide'|'delete-drafts';
type PendingAction = {kind:Exclude<BulkKind,'publish'>;ids:string[];revision:number};
type Editing<T> = {base:T;value:T};
type Notice = {tone:'success'|'warning'|'error';message:string;details?:string[];entryId?:string};
type RecheckProgress = {done:number;total:number;attention:number};
type CatalogJob = CatalogBatchJob|CatalogSaleJob;
type CatalogWords = typeof catalogAdminCopy.ru;
const pageSize=24;
const emptyCollection = {name:'',nameUz:'',nameEn:''};
const collectionPerImportLimit=20, importLimit=500;
const filterOptions:CatalogFilter[] = ['any','attention','stale','published','draft','noImage','noVariants','edited'];

const collectionPresets=[
 {name:'Осенняя подборка',nameUz:'Kuzgi to‘plam',nameEn:'Autumn collection'},
 {name:'Готовый образ',nameUz:'Tayyor obraz',nameEn:'Complete outfit'},
 {name:'С одного магазина',nameUz:'Bitta do‘kondan',nameEn:'From one store'},
 {name:'Лучшие скидки',nameUz:'Eng yaxshi chegirmalar',nameEn:'Best deals'},
];
// The home-page collections block in the screen language (the rest of the catalog tab is Russian for now).
const collectionCopy={
 ru:{title:'Подборки на главной',intro:'Используйте их для одежды, косметики, распродаж, брендов или сезонных предложений.',create:'Создать',empty:'Создайте первую подборку и выберите её при импорте.',name:'Название подборки',nameUz:'Название на узбекском',nameEn:'Название на английском',visible:'Показывать',save:'Сохранить',saved:'Подборка сохранена',created:'Подборка создана',
  modalTitle:'Новая подборка',modalText:'Выберите готовый вариант — названия RU/UZ/EN заполнятся автоматически. Для своего названия достаточно RU; незаполненные языки покажут русское название.',presets:'Готовые подборки',field:'Название',saving:'Сохраняем…',submit:'Создать подборку'},
 uz:{title:'Bosh sahifadagi to‘plamlar',intro:'Ularni kiyim, kosmetika, chegirmalar, brendlar yoki mavsumiy takliflar uchun ishlating.',create:'Yaratish',empty:'Birinchi to‘plamni yarating va importda uni tanlang.',name:'To‘plam nomi',nameUz:'O‘zbekcha nomi',nameEn:'Inglizcha nomi',visible:'Ko‘rsatish',save:'Saqlash',saved:'To‘plam saqlandi',created:'To‘plam yaratildi',
  modalTitle:'Yangi to‘plam',modalText:'Tayyor variantni tanlang — RU/UZ/EN nomlari o‘zi to‘ladi. O‘z nomingiz uchun RU yetarli; to‘ldirilmagan tillarda ruscha nom ko‘rinadi.',presets:'Tayyor to‘plamlar',field:'Nomi',saving:'Saqlanmoqda…',submit:'To‘plam yaratish'},
 en:{title:'Home page collections',intro:'Use them for clothing, cosmetics, sales, brands or seasonal offers.',create:'Create',empty:'Create the first collection and pick it when importing.',name:'Collection name',nameUz:'Name in Uzbek',nameEn:'Name in English',visible:'Show',save:'Save',saved:'Collection saved',created:'Collection created',
  modalTitle:'New collection',modalText:'Pick a ready option — the RU/UZ/EN names fill in by themselves. For your own name RU is enough; languages left empty show the Russian name.',presets:'Ready collections',field:'Name',saving:'Saving…',submit:'Create collection'},
};
type CollectionWords=typeof collectionCopy.ru;

class CatalogRequestError extends Error {
  constructor(message:string,readonly status?:number){super(message)}
}

async function catalogResponse(response:Response):Promise<CatalogResult>{
  const data=(await response.json().catch(()=>null)??{}) as CatalogResult;
  if(!response.ok)throw new CatalogRequestError(data.error??'',response.status);
  return data;
}

async function catalogRequest(command:unknown,revision:number,signal?:AbortSignal){
  return catalogResponse(await fetch('/api/catalog',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,command}),signal,
  }));
}

function hostLabel(url:string){
  try{return new URL(url).hostname.replace(/^www\./,'')}
  catch{return url.slice(0,72)}
}

function originLabel(origin:CatalogEntry['origin'],words:CatalogWords){
  switch(origin){
    case 'customer-link':return words.source.customer;
    case 'operator-import':return words.source.operator;
    case 'bundled':return words.source.bundled;
    default:return words.source.legacy;
  }
}

function matchesScope(entry:CatalogEntry,scope:CatalogScope){
  switch(scope){
    case 'queue':return entry.queueState==='queued'&&!entry.published;
    case 'customer':return entry.origin==='customer-link'&&!entry.published;
    case 'published':return Boolean(entry.published);
    case 'previous':return !entry.published&&entry.queueState!=='queued';
    case 'all':return true;
  }
}

function sameValue<T>(left:T,right:T){
  return left===right||JSON.stringify(left)===JSON.stringify(right);
}

function removeEdit<T>(previous:Map<string,Editing<T>>,id:string){
  if(!previous.has(id))return previous;
  const next=new Map(previous);
  next.delete(id);
  return next;
}

function changeEdit<T>(previous:Map<string,Editing<T>>,id:string,base:T,value:T,initial=base){
  const saved=previous.get(id)?.base??base;
  if(sameValue(value,initial)&&sameValue(saved,base))return removeEdit(previous,id);
  return new Map(previous).set(id,{base:saved,value});
}

function rebaseDraft(edit:Editing<CatalogDraft>,latest:CatalogDraft){
  const next={...latest};
  const keys=Object.keys({...edit.base,...edit.value}) as Array<keyof CatalogDraft>;
  for(const key of keys){
    if(sameValue(edit.value[key],edit.base[key]))continue;
    if(!sameValue(latest[key],edit.base[key])&&!sameValue(latest[key],edit.value[key]))return undefined;
    Object.assign(next,{[key]:edit.value[key]});
  }
  return next;
}

function editorDraft(draft:CatalogDraft):CatalogDraft{
  const description=cleanGeneratedCatalogDescription(draft.description);
  return description===draft.description?draft:{...draft,description};
}

function messageOf(error:unknown,fallback:string){
  return error instanceof Error&&error.message?error.message:fallback;
}

function keepLatestJob<T extends CatalogJob>(previous:T|undefined,next:T){
  return previous&&previous.updatedAt>next.updatedAt?previous:next;
}

function useJobStep(job:CatalogJob|undefined,kind:'batch-step'|'sale-step',onResult:(result:CatalogResult)=>void,requestError:string){
  const [failure,setFailure]=useState<{id:string;updatedAt:number;message:string;retryAt:number}|null>(null);
  const issue=failure&&job?.id===failure.id&&job.updatedAt===failure.updatedAt?failure:null;
  useEffect(()=>{
    if(!job||job.status!=='running'||issue?.retryAt===Infinity)return;
    const controller=new AbortController();
    const wait=Math.max(2500,job.leaseUntil-Date.now(),(job.retryAt??0)-Date.now(),(issue?.retryAt??0)-Date.now());
    const timer=window.setTimeout(async()=>{
      try{
        const result=await catalogRequest({kind,id:job.id,...(kind==='batch-step'?{jobOnly:true}:{})},0,controller.signal);
        if(controller.signal.aborted)return;
        if(!result.batchJob&&!result.saleJob)throw new CatalogRequestError(requestError,404);
        setFailure(null);
        onResult(result);
      }catch(error){
        if(controller.signal.aborted)return;
        const status=error instanceof CatalogRequestError?error.status:undefined;
        const delay=status===401||status===403||status===404?Infinity:status===429?61_000:15_000;
        setFailure({id:job.id,updatedAt:job.updatedAt,message:messageOf(error,requestError),retryAt:Date.now()+delay});
      }
    },wait);
    return ()=>{window.clearTimeout(timer);controller.abort()};
  },[issue,job,kind,onResult,requestError]);
  return {issue,clearFailure:()=>setFailure(null)};
}

export function CatalogAdmin({initialEntryId,onDirtyChange}:{initialEntryId?:string;onDirtyChange?:(dirty:boolean)=>void}){
  const {state,pricing}=useMarket(),lang=state.communication.language,w=catalogAdminCopy[lang],cw=pickLocale(collectionCopy,lang);
  const [panel,setPanel]=useState<CatalogPanel>('products');
  const [document,setDocument]=useState<CatalogDocument|null>(null),latestDocument=useRef<CatalogDocument|null>(null);
  const [loadError,setLoadError]=useState(''),[busy,setBusy]=useState('');
  const activeAction=useRef('');
  const [notice,setNotice]=useState<Notice|null>(null);
  const [urls,setUrls]=useState(''),[country,setCountry]=useState('США'),[collectionIds,setCollectionIds]=useState<string[]>([]);
  const [saleJob,setSaleJob]=useState<CatalogSaleJob>(),[batchJob,setBatchJob]=useState<CatalogBatchJob>();
  const [storeHealth,setStoreHealth]=useState<StoreHealth>({});
  const [scope,setScope]=useState<CatalogScope>(initialEntryId?'all':'queue'),[filter,setFilter]=useState<CatalogFilter>('any');
  const [search,setSearch]=useState(initialEntryId??'');
  const [visibleCount,setVisibleCount]=useState(pageSize),[refreshClock,setRefreshClock]=useState(()=>Date.now());
  const [selected,setSelected]=useState<string[]>([]),[open,setOpen]=useState<string|null>(initialEntryId??null);
  const [pendingAction,setPendingAction]=useState<PendingAction|null>(null);
  const [recheckProgress,setRecheckProgress]=useState<RecheckProgress|null>(null);
  const [newCollection,setNewCollection]=useState<typeof emptyCollection|null>(null);
  const [collectionError,setCollectionError]=useState('');
  const [draftEdits,setDraftEdits]=useState(new Map<string,Editing<CatalogDraft>>());
  const [collectionEdits,setCollectionEdits]=useState(new Map<string,Editing<CatalogCollection>>());
  const dirty=draftEdits.size>0||collectionEdits.size>0||Boolean(newCollection&&(newCollection.name.trim()||newCollection.nameUz.trim()||newCollection.nameEn.trim()));
  useEffect(()=>{onDirtyChange?.(dirty)},[dirty,onDirtyChange]);

  const applyResult=useCallback((data:CatalogResult)=>{
    const previous=latestDocument.current;
    const patch=data.recheckPatch;
    let next=data.document;
    if(!next&&patch&&previous?.revision===patch.fromRevision){
      const updates=new Map(patch.entries.map(entry=>[entry.id,entry]));
      next={...previous,revision:patch.revision,
        entries:previous.entries.map(entry=>updates.get(entry.id)??entry),availabilityReports:patch.availabilityReports};
    }
    if(next&&(!previous||next.revision>previous.revision)){
      latestDocument.current=next;
      setDocument(next);
    }
    const batch=data.batchJob,sale=data.saleJob;
    if(batch)setBatchJob(previous=>keepLatestJob(previous,batch));
    if(sale)setSaleJob(previous=>keepLatestJob(previous,sale));
    if(data.storeHealth)setStoreHealth(data.storeHealth);
  },[]);

  const load=useCallback((signal?:AbortSignal)=>fetch('/api/catalog?admin=1',{cache:'no-store',signal})
    .then(catalogResponse).then(data=>{
    if(!data.document)throw new Error(w.loadFailed);
    if(!signal?.aborted){
      applyResult(data);
      setLoadError('');
      setRefreshClock(Date.now());
    }
    return latestDocument.current??data.document;
  }),[applyResult,w.loadFailed]);

  useEffect(()=>{
    const controller=new AbortController();
    void load(controller.signal).catch(error=>{
      if(!controller.signal.aborted)setLoadError(messageOf(error,w.loadFailed));
    });
    const timer=window.setInterval(()=>setRefreshClock(Date.now()),60_000);
    return ()=>{controller.abort();window.clearInterval(timer)};
  },[load,w.loadFailed]);

  const applyJobStep=useCallback((data:CatalogResult)=>{
    applyResult(data);
    if(data.batchJob?.status==='completed'||data.saleJob?.status==='completed'){
      void load().catch(error=>setNotice({tone:'warning',message:messageOf(error,w.loadFailed)}));
    }
  },[applyResult,load,w.loadFailed]);
  const batchPolling=useJobStep(batchJob,'batch-step',applyJobStep,w.saveFailed);
  const salePolling=useJobStep(saleJob,'sale-step',applyJobStep,w.saveFailed);

  function startAction(kind:string){
    if(activeAction.current)return false;
    activeAction.current=kind;
    setBusy(kind);
    setNotice(null);
    return true;
  }

  function finishAction(){
    activeAction.current='';
    setBusy('');
  }

  async function fail(error:unknown,recoverRevision=false,entryId?:string){
    if(recoverRevision&&error instanceof CatalogRequestError&&error.status===409){
      try{await load();setNotice({tone:'warning',message:w.catalogChanged,entryId});return}
      catch{}
    }
    setNotice({tone:'error',message:messageOf(error,w.saveFailed),entryId});
  }

  async function call(command:unknown,revision=latestDocument.current?.revision){
    if(revision===undefined)throw new Error(w.loading);
    const data=await catalogRequest(command,revision);
    applyResult(data);
    return data;
  }

  async function refreshList(){
    if(!startAction('reload'))return;
    try{
      await load();
      batchPolling.clearFailure();
      salePolling.clearFailure();
    }catch(error){
      setLoadError(messageOf(error,w.loadFailed));
      if(latestDocument.current)await fail(error);
    }finally{finishAction()}
  }

  async function controlJob(kind:'batch-control'|'sale-control',job:CatalogJob,resume:boolean){
    if(!startAction(kind))return;
    try{
      await call({kind,id:job.id,resume},0);
      if(kind==='batch-control')batchPolling.clearFailure();
      else salePolling.clearFailure();
    }catch(error){await fail(error,true)}
    finally{finishAction()}
  }

  const importQueue=useMemo(()=>parseCatalogImportQueue(urls),[urls]);
  const saleLink=importQueue.links.length===1&&isEbayStorefrontLink(importQueue.links[0]);
  const batchActive=Boolean(batchJob&&batchJob.status!=='completed'),saleActive=Boolean(saleJob&&saleJob.status!=='completed');
  const importBlocked=saleLink?saleJob?.status==='running':batchActive;
  const linksTooLong=importQueue.links.some(link=>link.length>3000);
  const importCapacityExceeded=importQueue.links.length>importLimit||linksTooLong;

  async function importAll(){
    const submitted=importQueue.links;
    if(!submitted.length||importBlocked||importCapacityExceeded||activeAction.current)return;
    if(saleLink&&saleJob?.status==='paused'&&(saleJob.sourceUrl!==submitted[0]
      ||saleJob.country!==country||!sameValue(saleJob.collectionIds,collectionIds))
      &&!window.confirm(w.replaceEbay))return;
    if(!startAction('import'))return;
    try{
      if(saleLink)await call({kind:'sale-start',url:submitted[0],collectionIds,country},0);
      else await call({kind:'batch-start',urls:submitted,collectionIds,country},0);
      setUrls(current=>removeImportedCatalogLinks(current,submitted));
      setNotice({tone:'success',message:w.jobSaved});
    }catch(error){await fail(error)}
    finally{finishAction()}
  }

  async function discover(){
    if(importQueue.links.length!==1||linksTooLong||!startAction('discover'))return;
    try{
      const data=await call({kind:'discover',url:importQueue.links[0]});
      if(data.urls?.length)setUrls(data.urls.join('\n'));
      setNotice({tone:data.urls?.length?'success':'warning',message:data.urls?.length?`${w.linksFound}: ${data.urls.length}`:w.noLinksFound});
    }catch(error){await fail(error)}
    finally{finishAction()}
  }

  async function runBulk(kind:BulkKind,ids:string[],revision:number){
    if(!ids.length||!startAction(kind))return;
    try{
      const data=await call({kind,ids},revision),skipped=data.skipped??[];
      if(kind==='delete-drafts'){
        setDraftEdits(current=>{
          const next=new Map(current);
          ids.forEach(id=>next.delete(id));
          return next;
        });
      }
      const rejected=new Set(data.skippedIds??[]);
      const touched=new Set(ids);
      setSelected(current=>current.filter(id=>!touched.has(id)||rejected.has(id)));
      setPendingAction(null);
      const message=kind==='publish'||kind==='confirm'
        ?`Опубликовано: ${data.published??ids.length-skipped.length}${skipped.length?` · Пропущено: ${skipped.length}`:''}`
        :kind==='hide'?`Карточек в архиве: ${ids.length}`:`Удалено черновиков: ${ids.length}`;
      setNotice({tone:skipped.length?'warning':'success',message,details:skipped});
    }catch(error){
      setPendingAction(null);
      await fail(error,true);
    }finally{finishAction()}
  }

  function openBulk(kind:PendingAction['kind'],ids:string[]){
    const revision=document?.revision;
    if(revision===undefined||!ids.length||activeAction.current)return;
    setPendingAction({kind,ids,revision});
  }

  async function recheck(ids:string[],manageSelection=false){
    const chunks=catalogRecheckBatches(ids);
    if(!chunks.length||!startAction('recheck'))return;
    const total=chunks.reduce((sum,chunk)=>sum+chunk.length,0);
    const attentionIds:string[]=[],details:string[]=[];
    let done=0,attention=0;
    setRecheckProgress({done,total,attention});
    try{
      for(const chunk of chunks){
        let data:CatalogResult;
        try{data=await call({kind:'recheck',ids:chunk,patchOnly:true})}
        catch(error){
          if(!(error instanceof CatalogRequestError)||error.status!==409)throw error;
          const refreshed=await load();
          data=await call({kind:'recheck',ids:chunk,patchOnly:true},refreshed.revision);
        }
        const results=data.recheckOutcomes??chunk.map((id,index)=>{
          const result=data.recheckResults?.[index];
          return {id,status:result?.endsWith(': проверено')?'checked':'review',message:result};
        });
        for(const [index,outcome] of results.entries()){
          if(outcome.status==='checked')continue;
          attentionIds.push(outcome.id);
          attention++;
          const detail=data.recheckResults?.[index]??outcome.message;
          if(detail)details.push(detail);
        }
        done+=chunk.length;
        setRecheckProgress({done,total,attention});
      }
      if(manageSelection)setSelected(attentionIds);
      setNotice({tone:attention?'warning':'success',message:`Обработано: ${done} из ${total} · Требуют внимания: ${attention}`,details});
    }catch(error){
      if(manageSelection)setSelected([...attentionIds,...chunks.flat().slice(done)]);
      setNotice({tone:'warning',message:`Обработано: ${done} из ${total} · Осталось: ${total-done}. ${messageOf(error,w.saveFailed)}`,details});
    }finally{setRecheckProgress(null);finishAction()}
  }

  async function refreshDue(){
    if(!startAction('refresh-due'))return;
    try{
      const data=await call({kind:'refresh-due'}),result=data.refreshResult;
      const message=result
        ?`Проверено: ${result.checked} · В наличии: ${result.available} · Нет в наличии: ${result.soldOut} · Требуют внимания: ${result.unknown+result.failed}${result.skipped?` · Пропущено: ${result.skipped}`:''}`
        :'Проверка источников завершена.';
      setNotice({tone:result&&(result.unknown||result.failed)?'warning':'success',message});
    }catch(error){await fail(error)}
    finally{finishAction()}
  }

  async function saveDraft(entry:CatalogEntry,value:CatalogDraft){
    const current=latestDocument.current?.entries.find(item=>item.id===entry.id);
    const base=draftEdits.get(entry.id)?.base??entry.draft;
    if(!current||!sameValue(base,current.draft)){
      setNotice({tone:'warning',message:w.remoteEdit,entryId:entry.id});
      return;
    }
    if(!startAction('edit'))return;
    try{
      await call({kind:'edit',id:entry.id,draft:value});
      setDraftEdits(previous=>removeEdit(previous,entry.id));
      setNotice({tone:'success',message:'Карточка сохранена',entryId:entry.id});
    }catch(error){await fail(error,true,entry.id)}
    finally{finishAction()}
  }

  async function saveCollection(collection:CatalogCollection){
    const current=latestDocument.current?.collections.find(item=>item.id===collection.id);
    const base=collectionEdits.get(collection.id)?.base;
    if(!current||(base&&!sameValue(base,current))){
      setNotice({tone:'warning',message:w.remoteCollection});
      return;
    }
    if(!startAction('collection'))return;
    try{
      await call({kind:'collection',collection});
      setCollectionEdits(previous=>removeEdit(previous,collection.id));
      setNotice({tone:'success',message:cw.saved});
    }catch(error){await fail(error,true)}
    finally{finishAction()}
  }

  async function addCollection(){
    if(!newCollection?.name.trim()||!document||document.collections.length>=catalogMaxCollections||!startAction('collection'))return;
    setCollectionError('');
    const id='collection-'+crypto.randomUUID();
    try{
      await call({kind:'collection',collection:{id,name:newCollection.name.trim(),nameUz:newCollection.nameUz.trim(),
        nameEn:newCollection.nameEn.trim(),description:'',visible:true,position:document.collections.length}});
      setCollectionIds(ids=>ids.length<collectionPerImportLimit?[...ids,id]:ids);
      setNewCollection(null);
      setNotice({tone:'success',message:cw.created});
    }catch(error){
      setCollectionError(messageOf(error,w.saveFailed));
      if(error instanceof CatalogRequestError&&error.status===409)await fail(error,true);
    }
    finally{finishAction()}
  }

  const indexed=useMemo(()=>{
    const scopes:CatalogScope[]=['queue','customer','published','previous','all'];
    const counts:Record<CatalogScope,number>={queue:0,customer:0,published:0,previous:0,all:0};
    const reportsById=new Map<string,NonNullable<CatalogDocument['availabilityReports']>>();
    for(const report of document?.availabilityReports??[]){
      if(report.resolvedAt)continue;
      const reports=reportsById.get(report.productId);
      if(reports)reports.push(report);
      else reportsById.set(report.productId,[report]);
    }
    const rows=(document?.entries??[]).map(entry=>{
      for(const scope of scopes)if(matchesScope(entry,scope))counts[scope]++;
      const {draft}=entry;
      const issues=catalogPublicationIssues(entry,'publish',refreshClock,pricing.rates);
      return {
        entry,issues,reports:reportsById.get(entry.id)??[],
        due:isWatchedCatalogEntry(entry)&&!isManualCatalogSource(draft.sourceUrl)&&catalogRefreshDueAt(entry)<=refreshClock,
        canConfirm:!entry.autoManaged&&!catalogPublicationIssues(entry,'confirm',refreshClock,pricing.rates).length,
        canDelete:!entry.published&&!isBundledCatalogEntry(entry.id),
        search:[entry.id,draft.name,draft.brand,draft.sourceUrl].join(' ').toLocaleLowerCase(),
      };
    });
    rows.sort((a,b)=>Number(Boolean(b.issues.length||b.reports.length))-Number(Boolean(a.issues.length||a.reports.length))||(b.entry.createdAt??0)-(a.entry.createdAt??0));
    return {rows,counts,refreshBatch:document?dueCatalogEntries(document,refreshClock).length:0};
  },[document,pricing.rates,refreshClock]);

  const editedFilter=filter==='edited'?draftEdits:null;
  const filtered=useMemo(()=>{
    const query=search.trim().toLocaleLowerCase();
    const directEntry=indexed.rows.find(row=>row.entry.id===search.trim());
    return indexed.rows.filter(row=>{
      const {entry,issues,reports}=row;
      const matches=directEntry?entry.id===directEntry.entry.id:row.search.includes(query);
      if(!matchesScope(entry,scope)||!matches)return false;
      switch(filter){
        case 'published':return Boolean(entry.published);
        case 'draft':return !entry.published;
        case 'attention':return Boolean(issues.length||reports.length);
        case 'stale':return row.due;
        case 'noImage':return !entry.draft.image;
        case 'noVariants':return !entry.draft.variants.some(isOrderableVariant);
        case 'edited':return editedFilter?.has(entry.id);
        default:return true;
      }
    });
  },[indexed,scope,search,filter,editedFilter]);

  const matchingIds=filtered.map(row=>row.entry.id);
  const selection=new Set(selected);
  const visibleSelection=filtered.filter(row=>selection.has(row.entry.id));
  const selectedIds=visibleSelection.map(row=>row.entry.id);
  const selectedConfirm=visibleSelection.filter(row=>row.canConfirm&&!draftEdits.has(row.entry.id)).map(row=>row.entry.id);
  const selectedDelete=visibleSelection.filter(row=>row.canDelete).map(row=>row.entry.id);
  const selectedHide=visibleSelection.filter(row=>row.entry.published||row.entry.queueState!=='archived').map(row=>row.entry.id);
  const pendingRows=filtered.filter(({entry})=>!entry.published&&entry.queueState==='queued'&&!draftEdits.has(entry.id));
  const publishable=pendingRows.filter(row=>!row.entry.autoManaged&&!row.issues.length).map(row=>row.entry.id);
  const confirmable=pendingRows.filter(row=>row.canConfirm&&row.issues.length>0).map(row=>row.entry.id);
  const allMatchingSelected=matchingIds.length>0&&selectedIds.length===matchingIds.length;
  const shown=Math.min(visibleCount,filtered.length);
  const hasFilters=Boolean(search.trim()||filter!=='any');
  const hideGlobalNotice=Boolean(notice?.entryId===open&&panel==='products'
    &&filtered.slice(0,shown).some(row=>row.entry.id===open));
  const importStatus=batchJob?.status==='running'||saleJob?.status==='running'?w.importActive:batchActive||saleActive?w.importPaused:'';
  const importError=batchPolling.issue?.message??salePolling.issue?.message;
  const pendingTitle=pendingAction?.kind==='confirm'?w.confirmTitle:pendingAction?.kind==='hide'?w.hideTitle:w.deleteTitle;
  const pendingHint=pendingAction?.kind==='confirm'?w.confirmHint:pendingAction?.kind==='hide'?w.hideHint:w.deleteHint;
  const pendingLabel=pendingAction?.kind==='confirm'?w.confirm:pendingAction?.kind==='hide'?w.hide:w.delete;

  if(!document)return <section className="surface admin-section catalog-load-state">
    {loadError?<><p role="alert">{loadError}</p><button type="button" className="btn secondary" disabled={!!busy} onClick={()=>void refreshList()}><RefreshCw className={busy?'spin':''}/>{busy?w.refreshing:w.retry}</button></>
      :<p role="status"><Loader2 className="spin" aria-hidden="true"/>{w.loading}</p>}
  </section>;

  function resetList(){
    setSelected([]);
    setVisibleCount(pageSize);
  }

  function showProduct(id:string){
    setPanel('products');
    setScope('all');
    setFilter('any');
    setSearch(id);
    resetList();
    setOpen(id);
  }

  function openCollectionForm(){
    setCollectionError('');
    setNewCollection(emptyCollection);
  }

  return <section className="catalog-workspace">
    <div className="catalog-workspace-toolbar">
      <nav className="catalog-workspace-nav" aria-label={w.workspace}>
        {([{id:'products',Icon:Package},{id:'imports',Icon:Link2},{id:'collections',Icon:FolderPlus}] as const).map(({id,Icon})=>
          <button key={id} type="button" className={panel===id?'active':''} aria-pressed={panel===id}
            aria-controls={`catalog-panel-${id}`} onClick={()=>setPanel(id)}>
            <Icon size={17} aria-hidden="true"/>{w[id]}
          </button>)}
      </nav>
      <button className="btn secondary catalog-reload" type="button" disabled={!!busy} onClick={()=>void refreshList()}
        aria-label={busy==='reload'?w.refreshing:w.reload} title={w.reload}>
        <RefreshCw className={busy==='reload'?'spin':''} size={16} aria-hidden="true"/><span>{busy==='reload'?w.refreshing:w.reload}</span>
      </button>
      {importStatus&&<button type="button" className="catalog-job-shortcut text-button" onClick={()=>setPanel('imports')}>
        {importStatus===w.importActive&&<Loader2 size={15} className="spin" aria-hidden="true"/>}{importStatus}
      </button>}
    </div>

    <div className="catalog-workspace-feedback" aria-live="polite" aria-atomic="false">
      {notice&&!hideGlobalNotice&&<div className={`notice ${notice.tone==='success'?'':notice.tone}`}>
        <p>{notice.message}</p>
        {Boolean(notice.details?.length)&&<details><summary>{w.results} ({notice.details?.length})</summary>
          <ul>{notice.details?.map((detail,index)=><li key={index}>{detail}</li>)}</ul>
        </details>}
      </div>}
      {recheckProgress&&<div className="catalog-recheck-progress" role="status">
        <label htmlFor="catalog-recheck-progress">Обработано: {recheckProgress.done} из {recheckProgress.total} · Требуют внимания: {recheckProgress.attention}</label>
        <progress id="catalog-recheck-progress" max={recheckProgress.total} value={recheckProgress.done}/>
      </div>}
    </div>

    <section id="catalog-panel-products" className="surface admin-section catalog-review" aria-labelledby="catalog-products-title" hidden={panel!=='products'}>
      <h2 id="catalog-products-title" className="sr-only">{w.products}</h2>
      <nav className="catalog-scope-tabs" aria-label={w.filter}>
        {(['queue','customer','published','previous','all'] as const).map(tab=><button type="button" key={tab}
          className={scope===tab?'active':''} aria-pressed={scope===tab} disabled={!!busy}
          onClick={()=>{setScope(tab);resetList()}}>{w[tab]}<span>{indexed.counts[tab]}</span></button>)}
      </nav>
      <div className="catalog-review-controls">
        <label><span>{w.search}</span><input type="search" placeholder={w.searchHint} value={search} disabled={!!busy}
          onChange={event=>{setSearch(event.target.value);resetList()}}/></label>
        <label><span>{w.filter}</span><select value={filter} disabled={!!busy}
          onChange={event=>{setFilter(event.target.value as CatalogFilter);resetList()}}>
          {filterOptions.map(option=><option key={option} value={option}>{w[option]}</option>)}
        </select></label>
        {hasFilters&&<button type="button" className="text-button" disabled={!!busy} onClick={()=>{setSearch('');setFilter('any');resetList()}}>
          {w.resetFilters}
        </button>}
      </div>

      {(indexed.refreshBatch>0||publishable.length>0||confirmable.length>0)&&<div className="catalog-bulk-actions">
        {indexed.refreshBatch>0&&<button type="button" className="btn secondary" disabled={!!busy} onClick={()=>void refreshDue()}>
          {busy==='refresh-due'?<Loader2 className="spin" aria-hidden="true"/>:<RefreshCw aria-hidden="true"/>}{w.refreshDue} ({indexed.refreshBatch})
        </button>}
        {publishable.length>0&&<button type="button" className="btn primary" disabled={!!busy}
          onClick={()=>void runBulk('publish',publishable,document.revision)}>
          <Send aria-hidden="true"/>{w.publishReady} ({publishable.length})
        </button>}
        {confirmable.length>0&&<button type="button" className="btn secondary" disabled={!!busy} onClick={()=>openBulk('confirm',confirmable)}>
          <BadgeCheck aria-hidden="true"/>{w.confirmReady} ({confirmable.length})
        </button>}
      </div>}

      <div className="catalog-selection-toolbar">
        <span aria-live="polite">{selectedIds.length?`${w.selected}: ${selectedIds.length} · `:''}{w.found}: {filtered.length}</span>
        {matchingIds.length>0&&<button type="button" className="btn secondary" disabled={!!busy}
          onClick={()=>setSelected(allMatchingSelected?[]:matchingIds)}>
          {allMatchingSelected?w.clearSelection:`${w.selectMatching} (${matchingIds.length})`}
        </button>}
      </div>
      {selectedIds.length>0&&<div className="catalog-selection-actions" role="group" aria-label={w.actions}>
        <button type="button" className="btn secondary" disabled={!!busy} onClick={()=>void recheck(selectedIds,true)}>
          {busy==='recheck'?<Loader2 className="spin" aria-hidden="true"/>:<RefreshCw aria-hidden="true"/>}{w.recheck} ({selectedIds.length})
        </button>
        {selectedConfirm.length>0&&<button type="button" className="btn secondary" disabled={!!busy} onClick={()=>openBulk('confirm',selectedConfirm)}>
          <BadgeCheck aria-hidden="true"/>{w.confirm} ({selectedConfirm.length})
        </button>}
        {selectedHide.length>0&&<button type="button" className="btn secondary" disabled={!!busy} onClick={()=>openBulk('hide',selectedHide)}>
          <EyeOff aria-hidden="true"/>{w.hide} ({selectedHide.length})
        </button>}
        {selectedDelete.length>0&&<button type="button" className="btn catalog-delete-action" disabled={!!busy} onClick={()=>openBulk('delete-drafts',selectedDelete)}>
          <Trash2 aria-hidden="true"/>{w.delete} ({selectedDelete.length})
        </button>}
        {!allMatchingSelected&&<button type="button" className="text-button" disabled={!!busy} onClick={()=>setSelected([])}>{w.clearSelection}</button>}
      </div>}

      <div className="catalog-drafts">
        {filtered.slice(0,shown).map(({entry,issues,reports,canConfirm,canDelete})=>{
          const {id,draft}=entry,expanded=open===id,edited=draftEdits.get(id);
          const conflict=Boolean(edited&&expanded&&!sameValue(edited.base,draft));
          const merged=edited&&conflict?rebaseDraft(edited,draft):undefined;
          const visibleDraft=edited?.value??(expanded?editorDraft(draft):draft);
          const status=entry.published?w.live:entry.autoHiddenAt?w.soldOut:entry.queueState==='archived'?w.hidden:issues.length?w.needsReview:entry.queueState==='queued'?w.inQueue:w.draftState;
          const statusClass=entry.published?'draft-live':entry.autoHiddenAt||issues.length?'draft-review':entry.queueState==='queued'?'draft-new':'draft-ready';
          const detail=entry.refresh?.lastError??draft.lastCheckError??issues.join(' · ');
          const verdict=detail?catalogQueueVerdict(detail,entry.refresh?.status==='sold-out'):undefined;
          const image=safeImage(draft.image,draft.sourceUrl);
          return <article id={`catalog-${id}`} key={id} className={`catalog-draft${expanded?' expanded':''}`}>
            <label className="catalog-select">
              <input type="checkbox" aria-label={`${w.selected} — ${draft.name||w.unnamed}`} checked={selection.has(id)} disabled={!!busy}
                onChange={event=>setSelected(current=>event.target.checked?[...current,id]:current.filter(item=>item!==id))}/>
              <span className={statusClass}>{status}</span>
            </label>
            <button className="catalog-draft-summary" type="button" aria-expanded={expanded} aria-controls={expanded?`catalog-editor-${id}`:undefined}
              onClick={()=>setOpen(expanded?null:id)}>
              {image?<img src={image} alt="" loading="lazy"/>:<span aria-hidden="true"><ImageIcon/></span>}
              <div>
                <b>{draft.name||w.unnamed}</b>
                <small className="catalog-card-store">{hostLabel(draft.sourceUrl)} · {originLabel(entry.origin,w)}</small>
                <span className="catalog-card-price">{draft.price!==undefined&&draft.price>0
                  ?`${draft.price} ${draft.currency||`· ${w.noCurrency}`}`:w.noPrice}</span>
                {verdict&&<em>{verdict.text}</em>}
                {reports.length>0&&<small>{w.reports}: {reports.length}</small>}
                {edited&&<small className="catalog-edit-indicator">{w.unsaved}</small>}
                {draft.confirmedAt!==undefined&&<span className="catalog-operator-confirmed"><BadgeCheck aria-hidden="true"/>{operatorConfirmedLabel(draft.confirmedAt)}</span>}
              </div>
              <ChevronDown className={expanded?'open':''} aria-hidden="true"/>
            </button>
            {verdict?.action&&!(verdict.action==='delete'&&!canDelete)&&<button type="button" className="btn secondary catalog-quick-action" disabled={!!busy}
              onClick={()=>{
                if(verdict.action==='recheck')void recheck([id]);
                else if(verdict.action==='delete')openBulk('delete-drafts',[id]);
                else setOpen(id);
              }}>{verdict.label}</button>}
            {expanded&&<DraftEditor id={`catalog-editor-${id}`} entry={entry} value={visibleDraft}
              collections={document.collections} disabled={!!busy} dirty={Boolean(edited)} conflict={conflict} canDelete={canDelete}
              canPublish={!issues.length} canConfirm={canConfirm} words={w} now={refreshClock} reports={reports}
              feedback={notice?.entryId===id?notice:undefined}
              onChange={value=>setDraftEdits(current=>changeEdit(current,id,draft,value,editorDraft(draft)))}
              onReset={()=>setDraftEdits(current=>removeEdit(current,id))}
              onRebase={merged?()=>setDraftEdits(current=>changeEdit(removeEdit(current,id),id,draft,merged,editorDraft(draft))):undefined}
              onDelete={()=>openBulk('delete-drafts',[id])}
              onSave={()=>void saveDraft(entry,visibleDraft)}
              onPublish={()=>void runBulk('publish',[id],document.revision)}
              onConfirm={()=>openBulk('confirm',[id])}
              onHide={()=>openBulk('hide',[id])}/>}
          </article>;
        })}
      </div>
      {!shown&&<div className="catalog-empty-state">
        <p>{hasFilters?w.noMatching:w.empty}</p>
        {!hasFilters&&scope==='queue'&&<button type="button" className="btn secondary" onClick={()=>setPanel('imports')}><Link2 aria-hidden="true"/>{w.addLinks}</button>}
      </div>}
      {shown>0&&<div className="catalog-list-footer">
        <span>{w.shown}: {shown} / {filtered.length}</span>
        {shown<filtered.length&&<button type="button" className="btn secondary" onClick={()=>setVisibleCount(count=>count+pageSize)}>
          {w.showMore} ({Math.min(pageSize,filtered.length-shown)})
        </button>}
      </div>}
    </section>

    <section id="catalog-panel-imports" className="surface catalog-importer" aria-labelledby="catalog-import-title" hidden={panel!=='imports'}>
      <div className="catalog-import-intro">
        <h2 id="catalog-import-title">{w.imports}</h2>
        <p>{w.importIntro}</p>
      </div>
      {importError&&<div className="notice warning" role="status">{importError}</div>}
      <div className="catalog-import-form">
        <div className="paste-field-head">
          <label htmlFor="catalog-import-urls">{w.importLinks}</label>
          <PasteButton targetId="catalog-import-urls" locale={lang} multiline disabled={!!busy} onPaste={setUrls}/>
        </div>
        <textarea id="catalog-import-urls" aria-describedby="catalog-import-summary" aria-invalid={importCapacityExceeded||undefined}
          disabled={!!busy} value={urls} onChange={event=>setUrls(event.target.value)}
          placeholder={'https://shop.example/products/item-1\nhttps://shop.example/products/item-2'}/>
        <div id="catalog-import-summary" className="catalog-import-queue-summary" aria-live="polite">
          <span>{w.uniqueLinks}: {importQueue.links.length}</span>
          {importQueue.duplicates>0&&<span>{w.duplicates}: {importQueue.duplicates}</span>}
          {importQueue.invalid.length>0&&<span>{w.invalidLines}: {importQueue.invalid.length}</span>}
        </div>
        {importCapacityExceeded&&<p className="notice warning" role="alert">{w.importLimit}</p>}
        <CatalogStoreHealth queue={importQueue.links} health={storeHealth}/>
        <details className="catalog-import-options">
          <summary>{w.importOptions}</summary>
          <label>{w.dispatchCountry}<input value={country} maxLength={80} disabled={!!busy} onChange={event=>setCountry(event.target.value)}/></label>
          <fieldset>
            <legend>{w.collections}</legend>
            <div>{document.collections.map(collection=><label key={collection.id}>
              <input type="checkbox" checked={collectionIds.includes(collection.id)}
                disabled={!!busy||collectionIds.length>=collectionPerImportLimit&&!collectionIds.includes(collection.id)}
                onChange={event=>setCollectionIds(current=>event.target.checked?[...current,collection.id]:current.filter(id=>id!==collection.id))}/>
              {collection.name}</label>)}
              <button type="button" className="text-button" disabled={!!busy||document.collections.length>=catalogMaxCollections}
                onClick={openCollectionForm}><FolderPlus size={16} aria-hidden="true"/>{cw.modalTitle}</button>
            </div>
          </fieldset>
        </details>
        <div className="catalog-import-actions">
          <button type="button" className="btn primary" disabled={!!busy||!importQueue.links.length||importBlocked||importCapacityExceeded} onClick={()=>void importAll()}>
            {busy==='import'?<Loader2 className="spin" aria-hidden="true"/>:<Link2 aria-hidden="true"/>}
            {saleLink?w.startEbay:`${w.addLinks} (${importQueue.links.length})`}
          </button>
          {!saleLink&&<button type="button" className="btn secondary" disabled={!!busy||importQueue.links.length!==1||linksTooLong} onClick={()=>void discover()}>
            {busy==='discover'?<Loader2 className="spin" aria-hidden="true"/>:<Package aria-hidden="true"/>}{w.discoverItems}
          </button>}
        </div>
        {importBlocked&&<p className="micro">{w.finishImportFirst}</p>}
      </div>
      {batchJob&&<CatalogBatchProgress key={batchJob.id} job={batchJob} disabled={!!busy}
        onControl={()=>void controlJob('batch-control',batchJob,batchJob.status==='paused')}
        onRetry={failed=>setUrls(current=>{
          const present=new Set(parseCatalogImportQueue(current).links);
          return [current.trimEnd(),...failed.filter(link=>!present.has(link))].filter(Boolean).join('\n');
        })}
        onOpen={id=>{if(!latestDocument.current?.entries.some(entry=>entry.id===id))void refreshList();showProduct(id)}}/>}
      {saleJob&&<CatalogSaleProgress job={saleJob} disabled={!!busy} onControl={()=>void controlJob('sale-control',saleJob,saleJob.status==='paused')}/>}
    </section>

    <section id="catalog-panel-collections" className="surface admin-section catalog-collection-panel" aria-labelledby="catalog-collections-title" hidden={panel!=='collections'}>
      <div className="admin-section-head">
        <div><h2 id="catalog-collections-title">{cw.title}</h2><p>{cw.intro}</p></div>
        <button className="btn primary" type="button" disabled={!!busy||document.collections.length>=catalogMaxCollections} onClick={openCollectionForm}>
          <FolderPlus aria-hidden="true"/>{cw.create}
        </button>
      </div>
      <div className="catalog-collections">
        {document.collections.length?[...document.collections].sort((a,b)=>a.position-b.position).map(collection=>{
          const edit=collectionEdits.get(collection.id);
          return <CollectionRow key={collection.id} value={edit?.value??collection} words={cw} workspace={w} disabled={!!busy}
            dirty={Boolean(edit)} conflict={Boolean(edit&&!sameValue(edit.base,collection))}
            onChange={value=>setCollectionEdits(current=>changeEdit(current,collection.id,collection,value))}
            onReset={()=>setCollectionEdits(current=>removeEdit(current,collection.id))}
            onSave={value=>void saveCollection(value)}/>;
        }):<p className="micro">{cw.empty}</p>}
      </div>
    </section>

    <Modal open={newCollection!==null} onClose={()=>{if(!busy)setNewCollection(null)}} title={cw.modalTitle} description={cw.modalText} locale={lang}>
      <form className="collection-create-form" onSubmit={event=>{event.preventDefault();void addCollection()}}>
        <fieldset className="collection-presets"><legend>{cw.presets}</legend><div>{collectionPresets.map(preset=>
          <button key={preset.name} type="button" className="btn secondary" disabled={!!busy} onClick={()=>setNewCollection(preset)}>
            {pickLocale({ru:preset.name,uz:preset.nameUz,en:preset.nameEn},lang)}
          </button>)}</div></fieldset>
        <label>{cw.field} · RU<input autoFocus maxLength={80} required disabled={!!busy} value={newCollection?.name??''}
          onChange={event=>setNewCollection(value=>value?{...value,name:event.target.value}:value)}/></label>
        <label>{cw.field} · UZ<input maxLength={80} disabled={!!busy} value={newCollection?.nameUz??''}
          onChange={event=>setNewCollection(value=>value?{...value,nameUz:event.target.value}:value)}/></label>
        <label>{cw.field} · EN<input maxLength={80} disabled={!!busy} value={newCollection?.nameEn??''}
          onChange={event=>setNewCollection(value=>value?{...value,nameEn:event.target.value}:value)}/></label>
        {collectionError&&<p className="notice error" role="alert">{collectionError}</p>}
        <button className="btn primary" type="submit" disabled={!!busy||!newCollection?.name.trim()}>{busy?cw.saving:cw.submit}</button>
      </form>
    </Modal>

    <Modal locale={lang} open={Boolean(pendingAction)} onClose={()=>{if(!busy)setPendingAction(null)}} title={pendingTitle} description={pendingHint}>
      <p>{w.cardCount}: {pendingAction?.ids.length??0}</p>
      <div className="catalog-delete-dialog-actions">
        <button type="button" className="btn secondary" autoFocus disabled={!!busy} onClick={()=>setPendingAction(null)}>{w.cancel}</button>
        <button type="button" className={`btn ${pendingAction?.kind==='delete-drafts'?'catalog-delete-action':'primary'}`} disabled={!!busy||!pendingAction}
          onClick={()=>{if(pendingAction)void runBulk(pendingAction.kind,pendingAction.ids,pendingAction.revision)}}>
          {busy&&<Loader2 className="spin" aria-hidden="true"/>}{pendingLabel}
        </button>
      </div>
    </Modal>
  </section>;
}
function catalogDate(value?:number){return typeof value==='number'&&Number.isFinite(value)?new Date(value).toLocaleString('ru-RU'):'Нет данных'}
function operatorConfirmedLabel(confirmedAt:number){return `Наличие подтверждено оператором ${new Date(confirmedAt).toLocaleDateString('ru-RU')}`}
function CatalogRefreshDiagnostics({entry}:{entry:CatalogEntry}){
 const {refresh,draft}=entry,autoRefreshEnabled=isWatchedCatalogEntry(entry),nextCheckAt=refresh?.nextCheckAt??(autoRefreshEnabled?catalogRefreshDueAt(entry):undefined),nextCheckLabel=!autoRefreshEnabled?'После публикации':typeof nextCheckAt!=='number'?'Не назначена':catalogDate(nextCheckAt),lastError=refresh?.lastError??draft.lastCheckError;
 const status=refresh?.status==='available'?'Источник проверен и карточка обновлена':refresh?.status==='sold-out'?'Магазин подтвердил отсутствие вариантов':refresh?.status==='unknown'?'Ответ получен, данных для обновления недостаточно':refresh?.status==='failed'?'Ошибка запроса или обработки ответа':'Автоматическая проверка ещё не запускалась';
 const statusClass=refresh?.status==='failed'?'failed':refresh?.status==='unknown'||refresh?.status==='sold-out'?'attention':refresh?.status==='available'?'success':'neutral';
 return <section className="catalog-refresh-diagnostics" aria-label="Диагностика проверки магазина">
  <div className="catalog-refresh-diagnostics-head"><div><h3>Проверка магазина</h3><p className={`catalog-refresh-status ${statusClass}`}>{status}</p></div>{(refresh?.consecutiveFailures??0)>0&&<span className="catalog-refresh-failure-count">Ошибок подряд: {refresh?.consecutiveFailures}</span>}</div>
  <dl><div><dt>Последняя попытка</dt><dd>{catalogDate(refresh?.lastAttemptAt)}</dd></div><div><dt>Последний успешный ответ</dt><dd>{catalogDate(refresh?.lastSuccessAt)}</dd></div><div><dt>Дата данных карточки</dt><dd>{catalogDate(draft.checkedAt)}</dd></div><div><dt>Следующая проверка / повтор</dt><dd>{nextCheckLabel}</dd></div></dl>
  {lastError?<p className="catalog-refresh-error" role="status"><strong>Детали последней проверки:</strong> {lastError}</p>:<p className="catalog-refresh-no-error">Подробностей ошибки нет.</p>}
  {refresh?.lastChange&&<p className="catalog-refresh-change"><strong>Изменения источника:</strong> {refresh.lastChange}</p>}
  {draft.confirmedAt!==undefined&&<p className="catalog-operator-confirmed"><BadgeCheck aria-hidden="true"/>{operatorConfirmedLabel(draft.confirmedAt)} · следующий успешный ответ магазина заменит эту отметку</p>}
 </section>
}
function CatalogStoreHealth({queue,health}:{queue:string[];health:StoreHealth}){
  const labels={reads:'читается',partial:'читается частично',fails:'сейчас не читается',unknown:''};
  const hosts=[...new Set(queue.map(storeHost).filter(Boolean))];
  const rows=hosts.map(host=>({host,state:storeReadability(health[host]),duration:health[host]?.averageDurationMs,reason:health[host]?.reason}))
    .filter(row=>row.state!=='unknown');
  if(!rows.length)return null;
  return <ul className="catalog-store-health" aria-label="Недавние ответы магазинов">
    {rows.map(row=><li key={row.host} data-state={row.state}><b>{row.host}</b> · {labels[row.state]}
      {row.duration!==undefined&&<small> · в среднем {(row.duration/1000).toFixed(1)} с</small>}
      {row.state!=='reads'&&row.reason&&<small> · {row.reason.slice(0,90)}</small>}
    </li>)}
  </ul>;
}

function CatalogBatchProgress({job,disabled,onControl,onRetry,onOpen}:{
  job:CatalogBatchJob;disabled:boolean;onControl:()=>void;onRetry:(urls:string[])=>void;onOpen:(id:string)=>void;
}){
  const [showAll,setShowAll]=useState(false),[limit,setLimit]=useState(pageSize);
  const attention=job.results.filter(item=>item.status==='failed'||!item.published);
  const failed=attention.filter(item=>item.status==='failed');
  const results=showAll?job.results:attention;
  const title=job.status==='completed'?'Пакет обработан':job.status==='paused'?'Импорт на паузе':'Пакетный импорт';
  return <section className="catalog-import-progress" aria-labelledby="catalog-batch-title">
    <div className="catalog-import-progress-head">
      <h3 id="catalog-batch-title">{title}</h3><span aria-live="polite">Обработано: {job.results.length} из {job.urls.length}</span>
    </div>
    <progress aria-label="Ход пакетного импорта" max={job.urls.length||1} value={job.results.length}/>
    <p>Опубликовано: {job.results.length-attention.length} · На проверку: {attention.length-failed.length} · Ошибки: {failed.length}</p>
    {job.message&&<p className="notice warning" role="status">{job.message}{job.status==='running'?' Повторим автоматически.':''}</p>}
    {job.status!=='completed'&&<p className="micro">Прогресс сохранён. После закрытия страницы задание продолжится, если фоновый запуск настроен.</p>}
    <div className="catalog-job-actions">
      {job.status!=='completed'&&<button type="button" className="btn secondary" disabled={disabled} onClick={onControl}>
        {job.status==='paused'?'Продолжить':'Приостановить'}
      </button>}
      {job.status==='completed'&&failed.length>0&&<button type="button" className="btn secondary" disabled={disabled} onClick={()=>onRetry(failed.map(item=>item.url))}>
        Вернуть ссылки с ошибками в форму ({failed.length})
      </button>}
    </div>
    {job.results.length>0&&<details className="catalog-job-results">
      <summary>Результаты импорта ({job.results.length})</summary>
      <label><input type="checkbox" checked={showAll} onChange={event=>{setShowAll(event.target.checked);setLimit(pageSize)}}/>Показать успешные импорты</label>
      {!results.length&&<p className="micro">Все обработанные карточки опубликованы.</p>}
      <ul>{results.slice(0,limit).map(item=><li key={item.url} className={item.status==='failed'?'import-failed':item.published?'import-saved':'import-review'}>
        <div className="catalog-job-result">
          <strong>{item.status==='failed'?'Ошибка':item.published?'Опубликован':'На проверку'} · {hostLabel(item.url)}</strong>
          <small>{item.url}</small>
          {(item.reason||item.note)&&<p>{item.reason??item.note}</p>}
        </div>
        {item.id&&<button className="text-button" type="button" disabled={disabled} onClick={()=>onOpen(item.id!)}>Карточка</button>}
      </li>)}</ul>
      {limit<results.length&&<button type="button" className="btn secondary" onClick={()=>setLimit(n=>n+pageSize)}>Показать ещё</button>}
    </details>}
  </section>;
}

function CatalogSaleProgress({job,disabled,onControl}:{job:CatalogSaleJob;disabled:boolean;onControl:()=>void}){
  const title=job.status==='completed'?'Витрина eBay обработана':job.status==='paused'?'Импорт eBay на паузе':'Импорт скидок eBay';
  return <section className="catalog-import-progress" aria-labelledby="catalog-sale-title">
    <div className="catalog-import-progress-head"><h3 id="catalog-sale-title">{title}</h3><span aria-live="polite">Опубликовано: {job.published}</span></div>
    {job.total===undefined&&job.status!=='completed'
      ?<progress aria-label="Ход импорта eBay"/>
      :<progress aria-label="Ход импорта eBay" max={Math.max(job.total??0,job.scanned,1)} value={job.scanned}/>}
    <p>Просмотрено: {job.scanned}{job.total!==undefined?` из ${job.total}`:''} · Со скидкой: {job.matched} · Обработано: {job.processed}</p>
    <p>На проверку: {job.review} · Пропущено: {job.skipped}{job.failed>0?` · Ошибок при попытках: ${job.failed}`:''}</p>
    {job.message&&<p className="notice warning" role="status">{job.message}{job.status==='running'?' Повторим автоматически.':''}</p>}
    {job.limited&&<p className="notice warning">Достигнут лимит обработки витрины. Для остальных товаров выберите более узкую категорию.</p>}
    {job.status!=='completed'&&<div className="catalog-job-actions">
      <button type="button" className="btn secondary" disabled={disabled} onClick={onControl}>{job.status==='paused'?'Продолжить':'Приостановить'}</button>
    </div>}
    {job.recent.length>0&&<details className="catalog-job-results">
      <summary>Последние результаты ({job.recent.length})</summary>
      <ul>{job.recent.map((item,index)=><li key={`${item.url}:${index}`}><div className="catalog-job-result"><strong>{hostLabel(item.url)}</strong><p>{item.message}</p></div></li>)}</ul>
    </details>}
  </section>;
}

function CollectionRow({value,words,workspace,disabled,dirty,conflict,onChange,onReset,onSave}:{
  value:CatalogCollection;words:CollectionWords;workspace:CatalogWords;disabled:boolean;dirty:boolean;conflict:boolean;
  onChange:(v:CatalogCollection)=>void;onReset:()=>void;onSave:(v:CatalogCollection)=>void;
}){
  return <article className="catalog-collection-row">
    <label className="catalog-collection-name"><b aria-hidden="true">RU</b><input aria-label={words.name} maxLength={80} disabled={disabled}
      value={value.name} onChange={event=>onChange({...value,name:event.target.value})}/></label>
    <label className="catalog-collection-name"><b aria-hidden="true">UZ</b><input aria-label={words.nameUz} maxLength={80} disabled={disabled}
      value={value.nameUz} onChange={event=>onChange({...value,nameUz:event.target.value})}/></label>
    <label className="catalog-collection-name"><b aria-hidden="true">EN</b><input aria-label={words.nameEn} maxLength={80} disabled={disabled}
      value={value.nameEn} onChange={event=>onChange({...value,nameEn:event.target.value})}/></label>
    <label><input type="checkbox" checked={value.visible} disabled={disabled} onChange={event=>onChange({...value,visible:event.target.checked})}/>{words.visible}</label>
    <button type="button" className="btn secondary" disabled={disabled||!dirty||conflict||!value.name.trim()}
      onClick={()=>onSave({...value,name:value.name.trim(),nameUz:value.nameUz.trim(),nameEn:value.nameEn.trim()})}>
      <Check aria-hidden="true"/>{words.save}
    </button>
    {conflict&&<div className="notice warning catalog-collection-conflict" role="status">
      <p>{workspace.remoteCollection}</p>
      <button type="button" className="btn secondary" disabled={disabled} onClick={onReset}>{workspace.loadSaved}</button>
    </div>}
  </article>;
}

function DraftEditor({id,entry,value,collections,disabled,dirty,conflict,canDelete,canPublish,canConfirm,words,now,reports,feedback,onChange,onReset,onRebase,onDelete,onSave,onPublish,onConfirm,onHide}:{
  id:string;entry:CatalogEntry;value:CatalogDraft;collections:CatalogCollection[];disabled:boolean;dirty:boolean;conflict:boolean;
  canDelete:boolean;canPublish:boolean;canConfirm:boolean;words:CatalogWords;now:number;
  reports:NonNullable<CatalogDocument['availabilityReports']>;feedback?:Notice;
  onChange:(value:CatalogDraft)=>void;onReset:()=>void;onRebase?:()=>void;onDelete:()=>void;onSave:()=>void;
  onPublish:()=>void;onConfirm:()=>void;onHide:()=>void;
}){
  const {pricing}=useMarket(),store=Boolean(entry.autoManaged);
  const issues=catalogPublicationIssues({draft:value,autoManaged:entry.autoManaged},'publish',now,pricing.rates);
  const gallery=dedupeSafeImages(value.images,value.sourceUrl);
  return <div id={id} className="catalog-editor">
    <div className="catalog-editor-overview">
      {/^https:\/\//i.test(entry.draft.sourceUrl)&&<a className="text-link" href={entry.draft.sourceUrl} target="_blank" rel="noreferrer">
        <ExternalLink size={15} aria-hidden="true"/>{words.openStore} · {hostLabel(entry.draft.sourceUrl)}
      </a>}
      {dirty&&<span className="catalog-edit-indicator">{words.unsaved}</span>}
    </div>
    {conflict&&<div className="notice warning catalog-editor-conflict" role="status">
      <p>{words.remoteEdit}</p>
      {onRebase&&<button type="button" className="btn secondary" disabled={disabled} onClick={onRebase}>{words.mergeEdits}</button>}
      <button type="button" className="btn secondary" disabled={disabled} onClick={onReset}>{words.loadSaved}</button>
    </div>}
    <fieldset className="catalog-draft-fields" disabled={disabled}>
      <div className="two-fields catalog-title-price">
        <label>Название<input maxLength={140} value={value.name} onChange={event=>onChange({...value,name:event.target.value})}/></label>
        <label>Цена{value.currency?` · ${value.currency}`:''}<input type="number" min="0" step=".01" disabled={store}
          value={value.price??''} onChange={event=>onChange({...value,price:event.target.value?Number(event.target.value):undefined})}/></label>
      </div>
      <label>Главное фото<input type="url" maxLength={3000} disabled={store} value={value.image}
        onChange={event=>onChange({...value,image:event.target.value})}/></label>
      {store&&<p className="micro">Цену, фото и варианты обновляет магазин. Чтобы изменить эти поля, переведите карточку в архив. Цвет или размер можно убрать ниже.</p>}
      <VariantQuickRemove variants={value.variants} excluded={value.excludedOptions} store={store}
        onChange={(variants,excludedOptions)=>onChange({...value,variants,excludedOptions})}/>
      {collections.length>0&&<fieldset>
        <legend>{words.collections}</legend>
        <div>{collections.map(collection=>{
          const checked=value.collectionIds.includes(collection.id);
          return <label key={collection.id}><input type="checkbox" checked={checked}
            disabled={value.collectionIds.length>=collectionPerImportLimit&&!checked}
            onChange={event=>onChange({...value,collectionIds:event.target.checked?[...value.collectionIds,collection.id]:value.collectionIds.filter(id=>id!==collection.id)})}/>
            {collection.name}</label>;
        })}</div>
      </fieldset>}
      <details className="catalog-editor-more catalog-editor-diagnostics">
        <summary>История и диагностика проверки</summary>
        <CatalogRefreshDiagnostics entry={entry}/>
      </details>
      {reports.length>0&&<details className="catalog-editor-more">
        <summary>{words.reports} ({reports.length})</summary>
        <ul className="catalog-editor-reports">{reports.map(report=><li key={report.id}>
          {report.answer==='unavailable'?'Нет в наличии':'Есть в наличии'}{report.variant?` · ${report.variant}`:''} · {catalogDate(report.createdAt)}
        </li>)}</ul>
      </details>}
      <details className="catalog-editor-more">
        <summary>Бренд, вес, доставка, описание и варианты</summary>
        <div className="two-fields">
          <label>Бренд<input maxLength={100} value={value.brand} onChange={event=>onChange({...value,brand:event.target.value})}/></label>
          <label>Категория<select value={value.category} onChange={event=>onChange({...value,category:event.target.value as CatalogDraft['category']})}>
            {catalogCategories.map(category=><option key={category}>{category}</option>)}</select></label>
          <label>Страна<input maxLength={80} value={value.country} onChange={event=>onChange({...value,country:event.target.value})}/></label>
          <label>Валюта<input maxLength={3} disabled={store} value={value.currency}
            onChange={event=>onChange({...value,currency:event.target.value.toUpperCase()})}/></label>
          <label>Цена до скидки<input type="number" min=".01" step=".01" value={value.referencePrice??''}
            onChange={event=>onChange({...value,referencePrice:event.target.value?Number(event.target.value):undefined})}/></label>
          <label>Вес с коробкой, кг<input type="number" min=".01" max="49.5" step=".01" value={value.boxedWeight||''}
            onChange={event=>onChange({...value,boxedWeight:Number(event.target.value)})}/></label>
          <label title="Меньшее число поднимает карточку на витрине">Позиция на витрине<input type="number" inputMode="numeric" min="0" max="1000" step="1"
            placeholder="Без позиции" value={value.rank??''}
            onChange={event=>onChange({...value,rank:event.target.value===''?undefined:Math.min(1000,Math.max(0,Math.trunc(Number(event.target.value))||0))})}/></label>
        </div>
        <div className="catalog-shipping-editor">
          <label>Данные магазина о доставке до склада, USD<input type="number" min="0" max="10000" step=".01"
            value={value.sourceShippingUsd??''} placeholder="10" onChange={event=>onChange({...value,
              sourceShippingUsd:event.target.value===''?undefined:Number(event.target.value),
              sourceShippingEstimated:event.target.value===''?true:value.sourceShippingEstimated,
            })}/></label>
          <label className="catalog-shipping-estimate"><input type="checkbox" checked={value.sourceShippingEstimated!==false}
            disabled={value.sourceShippingUsd===undefined}
            onChange={event=>onChange({...value,sourceShippingEstimated:event.target.checked})}/>Сумма не подтверждена магазином</label>
          <small>Новые заказы рассчитываются по действующему тарифу доставки от магазина до склада.</small>
        </div>
        {gallery.length>0&&<div className="catalog-photo-gallery"><strong>Фото магазина · {gallery.length}</strong><div>
          {gallery.map((image,index)=><img key={image} src={image} alt={`Фото товара ${index+1}`} loading="lazy"/>)}</div></div>}
        <label>Описание<textarea maxLength={600} value={value.description} onChange={event=>onChange({...value,description:event.target.value})}/></label>
        <fieldset className="catalog-variant-lock" disabled={store}>
          <CatalogVariantMatrix variants={value.variants} sourceUrl={value.sourceUrl} onChange={variants=>onChange({...value,variants})}/>
        </fieldset>
      </details>
    </fieldset>
    {issues.length>0&&<p className="catalog-issues">Перед публикацией: {issues.join(', ')}</p>}
    {dirty&&!conflict&&<p className="micro">{words.saveFirst}</p>}
    {feedback&&<p className={`notice catalog-editor-feedback ${feedback.tone==='success'?'':feedback.tone}`} role="status">{feedback.message}</p>}
    <div className="catalog-editor-actions">
      <button type="button" className="btn secondary" disabled={disabled||conflict||value.boxedWeight<=0||value.boxedWeight>49.5} onClick={onSave}>
        <Check aria-hidden="true"/>Сохранить
      </button>
      <button type="button" className="btn primary" disabled={disabled||dirty||!canPublish} onClick={onPublish}>
        <Send aria-hidden="true"/>{entry.published?'Обновить на витрине':'Опубликовать'}
      </button>
      {canConfirm&&<button type="button" className="btn secondary" disabled={disabled||dirty} onClick={onConfirm}>
        <BadgeCheck aria-hidden="true"/>{words.confirm}
      </button>}
      {(entry.published||entry.queueState!=='archived')&&<button type="button" className="btn secondary" disabled={disabled} onClick={onHide}>
        <EyeOff aria-hidden="true"/>{words.hide}
      </button>}
      {canDelete&&<button type="button" className="btn catalog-delete-action" disabled={disabled} onClick={onDelete}>
        <Trash2 aria-hidden="true"/>Удалить
      </button>}
      {dirty&&!conflict&&<button type="button" className="text-button" disabled={disabled} onClick={onReset}>Отменить правки</button>}
    </div>
  </div>;
}
/**
 * Colors and sizes found on the store page as chips: one tap on × takes every variant of that color or size off the card.
 * The server keeps the list (`excludedOptions`), so store refreshes do not bring them back, on store-kept cards too
 * (owner, 10.10.2026). A chip under "Убраны" takes one back; its variants return with the next store check.
 */
function VariantQuickRemove({variants,excluded,store,onChange}:{variants:CatalogDraft['variants'];excluded:CatalogDraft['excludedOptions'];store:boolean;onChange:(variants:CatalogDraft['variants'],excluded:CatalogDraft['excludedOptions'])=>void}){
 const colors=[...new Set(variants.map(item=>item.color).filter((x):x is string=>!!x))],sizes=[...new Set(variants.map(item=>item.size).filter((x):x is string=>!!x))];
 const list={colors:excluded?.colors??[],sizes:excluded?.sizes??[]},removed=list.colors.length+list.sizes.length;
 if(!variants.length&&!removed)return <p className="catalog-variant-empty">Вариантов нет — добавьте вручную в «Дополнительно».</p>;
 const field=(key:'color'|'size')=>key==='color'?'colors' as const:'sizes' as const;
 // A store-kept card keeps at least one option: the server refuses to take them all off.
 const chips=(title:string,items:string[],key:'color'|'size')=>items.length>0&&<div className="catalog-chip-row"><strong>{title}</strong>{items.map(name=>{const rest=variants.filter(item=>item[key]!==name);return <button type="button" key={name} className="catalog-chip" disabled={store&&!rest.length} title={`Убрать все варианты: ${name}`} onClick={()=>onChange(rest,{...list,[field(key)]:[...list[field(key)],name]})}>{name} ×</button>})}</div>;
 const restore=(key:'colors'|'sizes',name:string)=>{const next={...list,[key]:list[key].filter(item=>item!==name)};onChange(variants,next.colors.length||next.sizes.length?next:undefined)};
 return <section className="catalog-variant-quick" aria-label="Цвета и размеры">{chips('Цвета',colors,'color')}{chips('Размеры',sizes,'size')}
  {removed>0&&<div className="catalog-chip-row catalog-chip-removed"><strong>Убраны</strong>{list.colors.map(name=><button type="button" key={'c:'+name} className="catalog-chip" title={`Вернуть цвет ${name} — появится после следующей проверки магазина`} onClick={()=>restore('colors',name)}>{name} ↺</button>)}{list.sizes.map(name=><button type="button" key={'s:'+name} className="catalog-chip" title={`Вернуть размер ${name} — появится после следующей проверки магазина`} onClick={()=>restore('sizes',name)}>{name} ↺</button>)}</div>}
  <small>Вариантов: {variants.length}. Нажмите на лишний цвет или размер, чтобы убрать его целиком; потом «Сохранить». Убранное не вернётся при обновлениях из магазина; возвращённое (↺) появится после следующей проверки магазина.</small></section>
}
function CatalogVariantMatrix({variants,sourceUrl,onChange}:{variants:CatalogDraft['variants'];sourceUrl:string;onChange:(variants:CatalogDraft['variants'])=>void}){
 const colors=new Set(variants.map(item=>item.color).filter(Boolean)),sizes=new Set(variants.map(item=>item.size).filter(Boolean));
 const update=(index:number,change:Partial<CatalogDraft['variants'][number]>)=>onChange(variants.map((item,itemIndex)=>itemIndex===index?{...item,...change}:item));
 return <section className="catalog-variant-panel" aria-label="Варианты товара">
  <header><div><h3>Размеры, цвета и цены магазина</h3><p>{variants.length} вариантов{colors.size?` · ${colors.size} цветов`:''}{sizes.size?` · ${sizes.size} размеров`:''}</p></div><button type="button" className="btn secondary" disabled={variants.length>=250} onClick={()=>onChange([...variants,{id:crypto.randomUUID(),label:'',available:false,availabilityKnown:false}])}>Добавить вариант</button></header>
  {!variants.length?<p className="catalog-variant-empty">Магазин не отдал варианты. Добавьте проверенный вариант перед публикацией.</p>:<div className="catalog-variant-scroll" role="region" aria-label="Таблица вариантов" tabIndex={0}><table className="catalog-variant-table"><thead><tr><th>Фото</th><th>Вариант</th><th>Цвет</th><th>Размер</th><th>Цена</th><th>Наличие</th><th></th></tr></thead><tbody>{variants.map((item,index)=>{const image=safeImage(item.image,sourceUrl),availability=item.availabilityKnown===false?'unknown':item.available?'available':'unavailable';return <tr key={item.id??`${item.label}:${index}`}><td>{image?<img src={image} alt="" loading="lazy"/>:<span className="catalog-variant-no-image">—</span>}</td><td><input aria-label={`Название варианта ${index+1}`} value={item.label} onChange={event=>update(index,{label:event.target.value})}/>{item.id&&<small>Артикул варианта: {item.id}</small>}</td><td><input aria-label={`Цвет варианта ${index+1}`} value={item.color??''} onChange={event=>update(index,{color:event.target.value||undefined})}/></td><td><input aria-label={`Размер варианта ${index+1}`} value={item.size??''} onChange={event=>update(index,{size:event.target.value||undefined})}/></td><td><input aria-label={`Цена варианта ${index+1}`} type="number" min="0" step=".01" value={item.price??''} onChange={event=>update(index,{price:event.target.value?Number(event.target.value):undefined})}/></td><td><select aria-label={`Наличие варианта ${index+1}`} value={availability} onChange={event=>{const status=event.target.value;update(index,status==='unknown'?{available:true,availabilityKnown:false}:status==='available'?{available:true,availabilityKnown:true}:{available:false,availabilityKnown:true})}}><option value="unknown">Уточним перед выкупом</option><option value="available">Есть в наличии</option><option value="unavailable">Нет в наличии</option></select></td><td><button type="button" className="text-button" aria-label={`Удалить вариант ${index+1}`} onClick={()=>onChange(variants.filter((_,itemIndex)=>itemIndex!==index))}>Удалить</button></td></tr>})}</tbody></table></div>}
 </section>
}
