"use client";

import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowRight,MessageCircle} from 'lucide-react';
import {launchCopy} from '@/lib/market/launch-copy';
import type {Locale} from '@/lib/market/i18n';

export function OrderTelegramLink({batchId,locale,auto=false}:{batchId:string;locale:Locale;auto?:boolean}) {
  const t=launchCopy[locale],started=useRef(false),pending=useRef(false);
  const [url,setUrl]=useState(''),[error,setError]=useState(false),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false);
  const open=useCallback(async()=>{
    if(pending.current)return;
    pending.current=true;setBusy(true);setError(false);
    try{
      const response=await fetch('/api/checkout/telegram',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({batchId})});
      const data=await response.json() as {url?:string;confirmedAt?:number|null};
      if(!response.ok||typeof data.url!=='string'||!/^https:\/\/t\.me\/[a-z0-9_]+(?:\?start=o_[a-z0-9_-]{32})?$/i.test(data.url))throw new Error();
      setConfirmed(Boolean(data.confirmedAt));
      setUrl(data.url);
      window.location.assign(data.url);
    }catch{setError(true)}finally{setBusy(false);pending.current=false}
  },[batchId]);
  useEffect(()=>{
    if(auto&&!started.current){started.current=true;queueMicrotask(()=>void open())}
  },[auto,open]);
  return <div className="co-telegram">
    <p>{confirmed?t.confirmed:t.next}</p>
    {error&&<p className="co-error" role="alert">{t.unavailable}</p>}
    {url ? <a className="btn primary co-telegram-action" href={url}><MessageCircle size={18} aria-hidden="true"/>{t.proceed}<ArrowRight size={17} aria-hidden="true"/></a>
      : <button className="btn primary co-telegram-action" type="button" disabled={busy} aria-busy={busy||undefined} onClick={()=>void open()}><MessageCircle size={18} aria-hidden="true"/>{busy?t.preparing:t.proceed}<ArrowRight size={17} aria-hidden="true"/></button>}
  </div>;
}
