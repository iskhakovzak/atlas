import {AuthError,telegramWebhook} from '@/lib/auth/server';
import {telegramNoticeHooks} from '@/lib/market/telegram-notices-server';
import {handleTelegramCommerce} from '@/lib/market/telegram-commerce-server';

// Authentication and order-notice commands share this webhook with the durable support inbox.
export async function POST(request:Request){
 let retry=false;
 try{await telegramWebhook(request,telegramNoticeHooks,async (raw,afterNotice)=>{
  try{return await handleTelegramCommerce(request,raw,afterNotice)}
  catch(error){retry=true;throw error}
 })}
 catch(error){
  if(error instanceof AuthError&&error.status===403)return new Response('forbidden',{status:403});
  if(error instanceof AuthError)return new Response('ok');
  console.error('Telegram bot update failed',error instanceof Error ? error.name : 'unknown');
  if(retry)return new Response('temporary failure',{status:503});
 }
 return new Response('ok');
}
