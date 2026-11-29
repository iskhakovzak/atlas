import {readFileSync} from 'node:fs';
import {signCatalogRefreshRequest} from '../lib/market/catalog-refresh-auth.ts';

try {
  const config = process.env.ATLAS_ENV_FILE ? JSON.parse(readFileSync(process.env.ATLAS_ENV_FILE, 'utf8')) : {};
  const secret = process.env.ATLAS_AUTH_SECRET ?? config.ATLAS_AUTH_SECRET;
  if (typeof secret!=='string' || !secret) throw new Error('Missing authentication binding');
  const path='/api/internal/telegram-outbox',timestamp=String(Date.now());
  const response=await fetch('http://127.0.0.1:3000'+path,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(20_000),
    headers:{'x-atlas-refresh-timestamp':timestamp,'x-atlas-refresh-signature':await signCatalogRefreshRequest(secret,timestamp,path)},
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Request rejected');
  }
  const {delivered,retry,failed}=await response.json();
  if (delivered||retry||failed) console.log(JSON.stringify({event:'atlas_telegram_outbox',delivered,retry,failed}));
} catch {
  console.error('Atlas Telegram outbox check failed');
  process.exitCode=1;
}
