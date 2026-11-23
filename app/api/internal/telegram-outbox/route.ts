import {env} from 'cloudflare:workers';
import {isAuthorizedCatalogRefresh} from '@/lib/market/catalog-refresh-auth';
import {telegramOutboxPath} from '@/lib/market/telegram-commerce';
import {flushTelegramOutbox} from '@/lib/market/telegram-commerce-server';
import {pruneCustomerEngagement} from '@/lib/market/customer-engagement-server';
import {deferBackground,failure,HttpError,json} from '@/lib/market/server';

export async function POST(request:Request) {
  try {
    if(!await isAuthorizedCatalogRefresh(request,env.ATLAS_AUTH_SECRET,Date.now(),telegramOutboxPath)) throw new HttpError(401,'err_1');
    deferBackground(pruneCustomerEngagement(),'Expired shopping analytics cleanup failed');
    return json(await flushTelegramOutbox());
  } catch(error) {return failure(error,request)}
}
