'use client';

import { Share2 } from 'lucide-react';
import { isNative, shareLink } from '@/lib/native/bridge';
import type { Locale } from '@/lib/market/i18n';
import { toast } from '@/lib/market/toast';
import { withCyrillic } from '@/lib/market/uz-cyrl';

// «Поделиться» beside the favourites heart of a catalog product (10.12.2026): the system share sheet on phones and in
// the apps (Telegram, WhatsApp…), where friends get the product page with its photo and sum; a browser without one
// copies the link instead. Cancelling the share sheet is not a failure and shows nothing.
const copy = /*@__PURE__*/withCyrillic({
  ru: { share: 'Поделиться', copied: 'Ссылка скопирована', failed: 'Не удалось скопировать ссылку' },
  uz: { share: 'Ulashish', copied: 'Havola nusxalandi', failed: 'Havolani nusxalab bo‘lmadi' },
  en: { share: 'Share', copied: 'Link copied', failed: 'Could not copy the link' },
});

/** The Clipboard API, then the old copy command for browsers and web views that refuse it. */
async function copyLink(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* below */ }
  const area = document.createElement('textarea');
  area.value = text; area.readOnly = true; area.style.position = 'fixed'; area.style.opacity = '0';
  document.body.appendChild(area); area.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { area.remove(); }
}

export function ShareButton({ title, path, locale }: { title: string; path: string; locale: Locale }) {
  const c = copy[locale];
  async function share() {
    const url = new URL(path, window.location.origin).href;
    if (isNative() || typeof navigator.share === 'function') { await shareLink({ title, url }); return; }
    if (await copyLink(url)) toast.success(c.copied); else toast.error(c.failed);
  }
  return <button type="button" className="lo-save lo-share" aria-label={c.share} title={c.share} onClick={() => void share()}><Share2 size={20} aria-hidden="true" /></button>;
}
