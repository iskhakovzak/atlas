import {ExternalLink} from 'lucide-react';
import {telegramPublicProfile} from '@/lib/auth/telegram-contact';
import type {Locale} from '@/lib/market/i18n';
import {withCyrillic} from '@/lib/market/uz-cyrl';
import {CopyText} from './copy-text';

const labels=withCyrillic({
  ru:'Открыть профиль Telegram',
  uz:'Telegram profilini ochish',
  en:'Open Telegram profile',
});

export function AdminTelegramContact({subject,username,locale}:{subject:string;username?:string|null;locale:Locale}) {
  const id=/^tg:(\d{1,20})$/.exec(subject)?.[1];
  const url=telegramPublicProfile(username);
  if(!id&&!url)return null;
  return <div className="admin-telegram-contact">
    {url&&<span className="admin-telegram-contact-value">
      <a href={url} target="_blank" rel="noreferrer" title={labels[locale]}>@{username} <ExternalLink size={13} aria-hidden="true"/></a>
      <CopyText text={'@'+username} locale={locale} what="telegramUsername"/>
    </span>}
    {id&&<span className="admin-telegram-contact-value">
      <span>Telegram ID <b>{id}</b></span>
      <CopyText text={id} locale={locale} what="telegramId"/>
    </span>}
  </div>;
}
