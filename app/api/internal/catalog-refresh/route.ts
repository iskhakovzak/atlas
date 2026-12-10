import {env} from 'cloudflare:workers';
import {failure,HttpError,json} from '@/lib/market/server';
import {apiErrorMessage,requestLocale} from '@/lib/market/i18n';
import {isAuthorizedCatalogRefresh} from '@/lib/market/catalog-refresh-auth';
import {acquireCatalogRefreshLease,refreshDueCatalog} from '@/lib/market/catalog-refresh';
import {refreshProviderBooks} from '@/lib/market/provider-usage';
import {purgePassportScans} from '@/lib/market/passport-scans-server';
import {pruneRetiredCatalogChunks} from '@/lib/market/catalog-server';
import {catalogMerchantRequest as merchantRequest} from '@/lib/importer/worker-fetch';

/**
 * This route is intentionally not a browser action: a separate scheduler signs
 * requests with a Worker secret. It never accepts a customer identity or a
 * caller-controlled batch size.
 */
export async function POST(request:Request){
  let release:undefined|(()=>Promise<void>);
  try{
    if(!await isAuthorizedCatalogRefresh(request,env.ATLAS_CATALOG_REFRESH_SECRET))throw new HttpError(401,'Недопустимый запрос обновления каталога.');
    release=await acquireCatalogRefreshLease();
    const result=await refreshDueCatalog(Date.now(),merchantRequest);
    // Hourly: settle Bright Data jobs nobody waited for and post yesterday's paid records to the books.
    const providers=await refreshProviderBooks();
    // Passport scans are no longer kept (13.10.2026): each run clears a batch of the old ones until none remain.
    const scans=await purgePassportScans(100).catch(error=>{console.error('Passport scan purge failed',error);return null});
    // Retired catalog generations past their reader grace day: the backlog goes in one hourly pass, not 200 per write.
    const retiredChunks=await pruneRetiredCatalogChunks(Date.now(),5000);
    return json({ok:true,...result,providerEntries:providers.inserted,passportScansRemoved:scans?.removed??0,retiredChunksRemoved:retiredChunks});
  }catch(error){return failure(error,request)}finally{try{await release?.()}catch{}}
}

export async function GET(request:Request){const locale=requestLocale(request);return json({error:locale==='ru'?'Используйте защищённый POST-запрос.':apiErrorMessage(405,locale)},405)}
