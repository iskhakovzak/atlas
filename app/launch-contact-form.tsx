"use client";
import {useState} from 'react';
import {ArrowRight,Phone} from 'lucide-react';
import {launchCopy} from '@/lib/market/launch-copy';
import {useMarket} from '@/lib/market/store';
import {uzPhone,uzPhoneDigits} from '@/lib/market/addresses';
import {toast} from '@/lib/market/toast';
import {UzPhoneInput} from './phone-input';

export function LaunchContactForm({required=false}:{required?:boolean}) {
  const {state,act,user}=useMarket(), t=launchCopy[state.communication.language];
  const [editing,setEditing]=useState(false), [busy,setBusy]=useState(false);
  const [phone,setPhone]=useState(()=>uzPhoneDigits(state.launchContact?.phone??''));
  const [handle,setHandle]=useState(()=>state.launchContact?.telegramUsername??'');
  const [invalid,setInvalid]=useState(false);
  if(!required&&!user)return null;
  return <section className={required?'surface access-card launch-contact':'surface launch-contact'} aria-labelledby="launch-contact-title">
    {required&&<span className="access-icon"><Phone size={20} aria-hidden="true"/></span>}
    <h2 id="launch-contact-title">{required?t.profileTitle:t.phone}</h2>
    {!required&&!editing ? <div className="launch-contact-saved">
      {state.launchContact?.phone&&<p>{state.launchContact.phone}{state.launchContact.telegramUsername?' · @'+state.launchContact.telegramUsername:''}</p>}
      <button type="button" className="btn secondary" onClick={()=>setEditing(true)}>
        {state.communication.language==='ru'?'Изменить контакты':state.communication.language==='en'?'Edit contact details':'Kontaktlarni tahrirlash'}
      </button>
    </div> : <>
      <p>{t.profileHelp}</p>
      <form onSubmit={async event=>{
        event.preventDefault();
        if(busy)return;
        if(phone.length!==9){setInvalid(true);document.getElementById('launch-phone')?.focus();return}
        setBusy(true);
        try{
          if(await act({type:'contact-profile',value:{phone:uzPhone(phone),telegramUsername:handle.trim()}},{queue:true})){
            if(!required){setEditing(false);toast.success(t.contactSaved)}
          }
        }finally{setBusy(false)}
      }}>
        <label className="field" htmlFor="launch-phone"><span>{t.phone}</span><span className="rf-phone"><span aria-hidden="true">+998</span>
          <UzPhoneInput id="launch-phone" required aria-invalid={invalid||undefined} aria-describedby={invalid?'launch-phone-format':undefined}
            digits={phone} onDigits={value=>{setPhone(value);setInvalid(false)}}/>
        </span>{invalid&&<small id="launch-phone-format" role="alert">{t.missing}</small>}</label>
        <label className="field" htmlFor="launch-tg"><span>{t.nickname}</span><input id="launch-tg" type="text" placeholder="@username" autoCapitalize="none"
          spellCheck={false} maxLength={33} pattern="@?[a-zA-Z0-9_]{4,32}" value={handle} onChange={event=>setHandle(event.target.value)}/></label>
        <button type="submit" className="btn primary" disabled={busy}>{busy?t.saving:t.save}<ArrowRight size={16} aria-hidden="true"/></button>
      </form>
    </>}
  </section>;
}
