import type { ReactNode, Ref } from "react";
import { Cookie } from "lucide-react";
import Link from "@/components/site-link";
import { withCyrillic } from "@/lib/market/uz-cyrl";

/**
 * The cookie card's words and boxes (8 December 2026). Two places draw it: the live card (app/storage-notice.tsx) and,
 * in the slot of the cart, the order by link, a product page and the account, the server's stand-in for a visitor who
 * has not chosen yet (app/consent-ghost.tsx). Both come from here, so the live card replaces the stand-in in the same
 * place at the same height and the page does not move (it used to push the page ~230 px down 1–3 s after load).
 * No hooks and no "use client": a server component renders it as well as the client chunk.
 */
export const consentCopy = /*@__PURE__*/withCyrillic({
  ru: {
    label: "Настройки cookies", title: "Мы используем cookies",
    body: "Необходимые — чтобы работали вход и корзина. Аналитику и партнёрские ссылки включим только с вашего согласия.",
    more: "Подробнее о cookies", all: "Принять всё", necessary: "Только необходимые", customise: "Настроить", collapse: "Свернуть", save: "Сохранить выбор",
    docs: ["Выбирая, вы принимаете ", "Условия использования", " и ", "Политику конфиденциальности", "."],
    always: "Всегда",
    categories: {
      necessary: ["Необходимые", "Вход, корзина, язык и тема, защита от злоупотреблений и отчёты об ошибках. Работают всегда."],
      analytics: ["Аналитика", "Замеры скорости страниц. После входа также сохраняем поисковые запросы о товарах, просмотры, клики и примерное активное время в магазине за 30 дней."],
      partners: ["Партнёрские ссылки", "Impact учитывает переходы по партнёрским ссылкам магазинов."],
    },
  },
  uz: {
    label: "Cookie sozlamalari", title: "Biz cookie-fayllardan foydalanamiz",
    body: "Zarurlari — kirish va savat ishlashi uchun. Analitika va hamkor havolalarini faqat roziligingiz bilan yoqamiz.",
    more: "Cookie haqida batafsil", all: "Hammasini qabul qilish", necessary: "Faqat zarurlari", customise: "Sozlash", collapse: "Yig‘ish", save: "Tanlovni saqlash",
    docs: ["Tanlov orqali siz ", "Foydalanish shartlari", " va ", "Maxfiylik siyosati", "ni qabul qilasiz."],
    always: "Doim",
    categories: {
      necessary: ["Zarur", "Kirish, savat, til va mavzu, suiiste’moldan himoya va xatolar haqida hisobotlar. Doim ishlaydi."],
      analytics: ["Analitika", "Sahifalar tezligini o‘lchaymiz. Hisobga kirgandan keyin mahsulot qidiruvlari, ko‘rishlar, bosishlar va do‘kondagi taxminiy faol vaqtni 30 kun saqlaymiz."],
      partners: ["Hamkor havolalari", "Impact do‘konlarning hamkor havolalari bo‘yicha o‘tishlarni hisobga oladi."],
    },
  },
  en: {
    label: "Cookie settings", title: "We use cookies",
    body: "Necessary ones keep sign-in and the cart working. Analytics and partner links stay off unless you allow them.",
    more: "About cookies", all: "Accept all", necessary: "Necessary only", customise: "Customise", collapse: "Collapse", save: "Save choice",
    docs: ["By choosing, you accept the ", "Terms of use", " and the ", "Privacy policy", "."],
    always: "Always on",
    categories: {
      necessary: ["Necessary", "Sign-in, cart, language and theme, abuse protection and error reports. Always on."],
      analytics: ["Analytics", "Page speed measurements. After sign-in we also keep product searches, views, clicks and approximate active shopping time for 30 days."],
      partners: ["Partner links", "Impact counts visits through stores’ partner links."],
    },
  },
});

export type ConsentCopy = (typeof consentCopy)["ru"];

type Props = {
  c: ConsentCopy; titleId: string; panelId: string; phase: "shown" | "leaving"; settings: boolean; docsMissing: boolean;
  /** In a page's slot rather than over the page. */
  inline: boolean;
  /** The server's stand-in: the same boxes, hidden from assistive technology and not clickable until the live card replaces it. */
  ghost?: boolean;
  /** The category switches (the live card only). */
  rows?: ReactNode;
  cardRef?: Ref<HTMLElement>;
  onAll?: () => void; onNecessary?: () => void; onSave?: () => void; onCustomise?: () => void;
};

export function ConsentCardView({ c, titleId, panelId, phase, settings, docsMissing, inline, ghost = false, rows, cardRef, onAll, onNecessary, onSave, onCustomise }: Props) {
  return <aside ref={cardRef} className={ghost ? "consent-card consent-ghost" : "consent-card"} data-inline={inline ? true : undefined} data-phase={phase} data-settings={settings}
    role={ghost ? undefined : "region"} aria-labelledby={ghost ? undefined : titleId} aria-hidden={ghost || undefined} inert={ghost || undefined}>
    <div className="consent-head">
      <span className="consent-icon" aria-hidden="true"><Cookie /></span>
      <div className="consent-copy">
        <p id={ghost ? undefined : titleId} className="consent-title">{c.title}</p>
        <p className="consent-body">{c.body} <Link href="/privacy#privacy-cookies">{c.more}</Link></p>
        {docsMissing && <p className="consent-docs">{c.docs[0]}<Link href="/terms">{c.docs[1]}</Link>{c.docs[2]}<Link href="/privacy">{c.docs[3]}</Link>{c.docs[4]}</p>}
      </div>
    </div>
    <div className="consent-panel" id={ghost ? undefined : panelId} data-open={settings} aria-hidden={!settings} inert={!settings}>
      <div className="consent-panel-inner">{rows && <ul aria-label={c.label}>{rows}</ul>}</div>
    </div>
    <div className="consent-actions">
      <button type="button" className="consent-btn" onClick={onAll}>{c.all}</button>
      {settings
        ? <button type="button" className="consent-btn" onClick={onSave}>{c.save}</button>
        : <button type="button" className="consent-btn" onClick={onNecessary}>{c.necessary}</button>}
    </div>
    <button type="button" className="consent-customise" aria-expanded={settings} aria-controls={ghost ? undefined : panelId} onClick={onCustomise}>{settings ? c.collapse : c.customise}</button>
  </aside>;
}
