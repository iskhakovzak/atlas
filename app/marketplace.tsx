'use client';
import {useKeyboardInset} from '@/lib/market/keyboard-inset';
import {Suspense,lazy,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type MouseEvent,type ReactNode} from 'react';
import {useRouter} from 'next/navigation';
import Link,{usePageLang,useWarmLinks} from '@/components/site-link';
import {ArrowUpRight,ArrowRight,ShoppingBag,Heart,LayoutGrid,Settings2,House,UserRound,MessageCircle,Plus,Search,X} from 'lucide-react';
import {ToasterSlot} from './toaster-slot';
import {money,balanceOf} from '@/lib/market/domain';
import {useMarket} from '@/lib/market/store';
import {loadChunk} from '@/lib/market/stale-build';
import {AccessView} from './access-view';
import {telegramHelpUrl,validBotName} from '@/lib/market/telegram-commerce';
import {navCopy,routeTitle,ui,type Locale,type NavCopy} from '@/lib/market/i18n';
import {useTheme} from 'next-themes';
import {HeaderLanguage} from './header-language';
import {NotificationsPanel} from './notifications-panel';
import {SiteFooter} from './site-footer';
import {marketplaceWords} from './marketplace-words';
import {signInPath} from '@/lib/market/access';
import {signInReturn} from '@/lib/auth/return-to';
import {pickLocale,uzText,withCyrillic} from '@/lib/market/uz-cyrl';
import {isUzbek} from '@/lib/market/i18n';
import {breadcrumbList,breadcrumbs,publicViewPaths} from '@/lib/seo/structured-data';
import {pageLanguageSet} from '@/lib/seo/locales';
import {JsonLd} from './json-ld';
import {CartAnnouncer} from './cart-announcer';
import {GuestCartMerge} from './guest-cart-merge';
import {useGuestCart} from './use-guest-cart';
import {guestUnits} from '@/lib/market/guest-cart';
import {ProfileMenu} from './profile-menu';
import {firstProfileAction,missingPassports} from '@/lib/market/profile-strip';
import {takeSignedIn} from '@/lib/market/action-session';
import {startNavigationFeedback} from '@/lib/market/navigation-feedback';
import {focusSearchKey,headerSearchLink,headerSearchTarget,readCatalogSearch,subscribeCatalogSearch} from '@/lib/market/shell-search';

const breadcrumbLabel:Record<Locale,string>=/*@__PURE__*/withCyrillic({uz:'Sahifa yo‘li',ru:'Путь по сайту',en:'Breadcrumb'});
const returnPath=()=>typeof window==='undefined'?'/':window.location.pathname+window.location.search;

// Page shell shared by every route: header, breadcrumb, footer and the phone's bottom bar (the same for everyone).
// Each page passes its own view as children, so a route only loads the code it renders and
// the server HTML carries the view in place (no lazy chunk, no hidden Suspense segment).
/** The page's view on <html data-view>, so page-wide CSS can be scoped to a page without html:has(main…): Chrome
 * re-checks such a :has() on every DOM insertion, and the home's ~350 rules cost 10–40 ms per change (7.10.2026).
 * The inline script sets it while the server HTML is parsed (before the first paint); the effect keeps it right
 * across client navigations, and lets the next page rise in when it replaces the previous one in place
 * (#main.view-entered, app/motion.css); the first page of a visit is drawn by the browser as it comes. */
let shownView:string|null=null;
function ViewMark({view}:{view:string}){
 useLayoutEffect(()=>{
  const html=document.documentElement;html.dataset.view=view;
  const changed=shownView!==null&&shownView!==view;shownView=view;
  const main=changed?document.getElementById('main'):null;
  let timer=0;
  // Every page renders its own <main>, so the class is new on it: no forced reflow to restart the animation.
  if(main){main.classList.add('view-entered');timer=window.setTimeout(()=>main.classList.remove('view-entered'),700)}
  return ()=>{window.clearTimeout(timer);main?.classList.remove('view-entered');if(html.dataset.view===view)delete html.dataset.view};
 },[view]);
 return <script dangerouslySetInnerHTML={{__html:`document.documentElement.dataset.view=${JSON.stringify(view)}`}}/>;
}

/** The header's last balance and cart count of this tab; read only on the client (the server renders without it). */
const subscribeNever=()=>()=>{};
function readSavedHeader(){try{return sessionStorage.getItem('atlas-header')}catch{return null}}
// The bottom bar's "Ссылка" sheet (app/link-sheet.tsx): its own chunk, asked for when a finger lands on the button.
const loadLinkSheet=()=>import('./link-sheet');
const LinkSheet=lazy(()=>loadChunk(loadLinkSheet).then(module=>({default:module.LinkSheet})));
const preloadLinkSheet=()=>{loadLinkSheet().catch(()=>undefined)};
/** Views reached through the profile: its tab and its menu button stay lit on them. */
const profileViews=new Set(['account','orders','balance','notifications','favorites','identity','declaration','documents','settings','parcel']);
/** Pages where the toast after sign-in would repeat what the page itself shows (the home card, the profile, the orders,
 *  the documents) or get in the way of a purchase. The mint strip under the header is gone since 1 November 2026. */
const actionToastQuiet=new Set(['catalog','account','parcel','orders','cart','checkout','login','operations','admin','analytics','documents','identity','batch']);
const loadActionToast=()=>import('./action-toast');


/** Phones (≤ 760 px): the header field is then the catalog's own search on /catalog and a store's page. */
const phoneMedia='(max-width: 760px)';
const subscribePhone=(change:()=>void)=>{const media=window.matchMedia(phoneMedia);media.addEventListener('change',change);return()=>media.removeEventListener('change',change)};
const readPhone=()=>window.matchMedia(phoneMedia).matches;

/** One field for the catalog search and for a pasted store link (a pasted link opens its calculation): wide screens from
 *  1200 px, and phones (≤ 760 px) between the logo and the bell, where it is a 40 px pill (app/shell.css, 1.11.2026).
 *  On a phone's catalog or store page (lib/market/shell-search.ts publishCatalogSearch) it is that page's search: what is
 *  typed filters the grid in place and goes to ?q= as the catalog's field did; a link still opens its calculation. */
function HeaderSearch({nav}:{nav:NavCopy}){
  const router=useRouter();
  const phone=useSyncExternalStore(subscribePhone,readPhone,()=>false);
  const catalog=useSyncExternalStore(subscribeCatalogSearch,readCatalogSearch,()=>null);
  const live=phone?catalog:null,liveQ=live?live.q:null;
  const [text,setText]=useState('');
  // The field follows the page's query (the address, «Сбросить всё», another page): adjusted while rendering.
  const [mirrored,setMirrored]=useState<string|null>(null);
  if(liveQ!==mirrored){setMirrored(liveQ);setText(liveQ??'')}
  const field=()=>document.getElementById('shell-search-input');
  function go(value:string){
    // On the catalog words are already searched as they are typed: Enter only puts the keyboard away.
    if(live&&!headerSearchLink(value)){field()?.blur();return}
    const href=headerSearchTarget(value);
    if(!href)return;
    // The phone's keyboard goes down with the field's focus before the next page comes.
    field()?.blur();
    // The same page with another query is a full load, as SiteLink does (those pages read the address once).
    if(window.location.pathname===href.split('?')[0]){window.location.assign(href);return}
    startNavigationFeedback();
    router.push(href);
    setText('');
  }
  function change(value:string){
    setText(value);
    // A link being typed is not a search: the grid stays as it is until Enter opens the link's calculation.
    if(live&&!headerSearchLink(value))live.set(value);
  }
  return <form role="search" className="shell-search" data-live={live?'':undefined} onSubmit={event=>{event.preventDefault();go(text)}}>
    {/* The magnifier is the field's submit button (Enter does the same); no word button, so long languages keep the field. */}
    <label className="sr-only" htmlFor="shell-search-input">{live?.placeholder??nav.searchPlaceholder}</label>
    <input id="shell-search-input" type="search" enterKeyHint="search" autoComplete="off" spellCheck={false} maxLength={2048} value={text} placeholder={phone?nav.search:nav.searchPlaceholder}
      onChange={event=>change(event.target.value)}
      onPaste={event=>{const pasted=event.clipboardData.getData('text');if(!headerSearchLink(pasted))return;event.preventDefault();setText(pasted.trim());go(pasted)}}/>
    {live&&text&&<button type="button" className="shell-search-clear" aria-label={nav.clearSearch} onClick={()=>{change('');field()?.focus()}}><X size={18} aria-hidden="true"/></button>}
    {/* After the field in the tab order; drawn before it (order: -1, app/shell.css). */}
    <button type="submit" className="shell-search-submit" aria-label={nav.searchShort} title={nav.searchShort}><Search size={18} aria-hidden="true"/></button>
  </form>;
}

/** `crumb`: a page under its section (a catalog product, a store): the breadcrumb then reads Home / section / this page;
 * with `crumbPath` (the page's own address) its BreadcrumbList names all three. */
export default function Marketplace({view,children,crumb,crumbPath,consentGhost}:{view:string;children?:ReactNode;crumb?:string;crumbPath?:string;/** The server's cookie card for the page's slot (app/consent-ghost.tsx). */consentGhost?:ReactNode}) {
 useKeyboardInset();
  const {state,ready,status,error,user,refresh,setLocale,sessionHint,siteContent,telegramBot}=useMarket();
  const router=useRouter();
  const configuredSupport=validBotName(siteContent.contacts.telegramSupport);
  const {theme}=useTheme();
  const locale=state.communication.language as Locale,words=ui(locale),pageLang=usePageLang();
  const modalWords=marketplaceWords(locale);
  // A guest's cart lives in the browser (redesign stage 6): its count shows in the header and the bottom bar too.
  const guestCart=useGuestCart().cart;
  const count=ready?state.cart.reduce((s,i)=>s+i.quantity,0):status==='guest'?guestUnits(guestCart):0,balance=balanceOf(state);
  const nav=navCopy[locale];
  const supportUrl=telegramHelpUrl(telegramBot,locale)??(configuredSupport?'https://t.me/'+configuredSupport:null);
  // The notifications panel belongs to the page it was opened on: moving to another page closes it.
  const [noticesFor,setNoticesFor]=useState<string|null>(null);
  const noticesOpen=noticesFor===view,setNoticesOpen=(open:boolean)=>setNoticesFor(open?view:null);
  // The "Ссылка" sheet: mounted on the first tap and kept, so it can animate its closing.
  const [linkOpen,setLinkOpen]=useState(false),[linkUsed,setLinkUsed]=useState(false);
  // A new tab or a full page load gets the account a moment after the page appears. Until it does, the header keeps
  // the member items with the last balance and cart count of this tab (sessionStorage), instead of blinking them out.
  const savedHeader=useSyncExternalStore(subscribeNever,readSavedHeader,()=>null);
  // The page to come back to after sign-in: '/' in the server HTML and while hydrating (so the bottom bar's link matches),
  // the real path right after. On /login the tab keeps that page's own return_to (signInReturn), not '/'.
  const here=useSyncExternalStore(subscribeNever,returnPath,()=>'/');
  const snapshot=useMemo(()=>{try{const saved=JSON.parse(savedHeader??'null');return saved&&typeof saved.balance==='number'&&typeof saved.count==='number'?saved as {balance:number;count:number}:null}catch{return null}},[savedHeader]);
  // The cart icons in the header and the bottom bar bump when something is added (app/cart-toast.tsx, 2 November 2026).
  useEffect(()=>{
    const bump=()=>{for(const icon of document.querySelectorAll<HTMLElement>('.shell-cart, .mobile-nav a[data-tab="cart"] .mobile-nav-icon')){icon.classList.remove('is-bump');void icon.offsetWidth;icon.classList.add('is-bump')}};
    window.addEventListener('atlas:cart-bump',bump);return()=>window.removeEventListener('atlas:cart-bump',bump);
  },[]);
  useEffect(()=>{try{if(ready)sessionStorage.setItem('atlas-header',JSON.stringify({balance,count}));else if(status==='guest')sessionStorage.removeItem('atlas-header')}catch{}},[ready,status,balance,count]);
  // A session cookie alone (a new tab) gives the member header too, just without the numbers until the account answers.
  const member=ready||(status==='loading'&&(!!snapshot||sessionHint)),known=ready||!!snapshot;
  const shownBalance=ready?balance:snapshot?.balance??0,shownCount=ready||status==='guest'?count:snapshot?.count??0;
  const walletAmount=known?(locale==='ru'?money(shownBalance):new Intl.NumberFormat(isUzbek(locale)?uzText(locale, 'uz-UZ'):'en-US').format(shownBalance)+(isUzbek(locale)?uzText(locale, ' so‘m'):' UZS')):'';
  // An order waits for the customer (an extra payment, a change to answer, a payment to finish, a recipient's passport):
  // a dot on the profile, and on «Документы» in its menu while a passport is missing. No strip under the header on every
  // page (owner, 1 November 2026): the home card and the profile say what waits, and one toast right after sign-in.
  const firstAction=ready?firstProfileAction(state):undefined;
  const attention=Boolean(firstAction);
  const passportNeeded=ready&&missingPassports(state).length>0;
  const toastChecked=useRef(false);
  useEffect(()=>{
   if(!ready||status!=='authenticated'||toastChecked.current)return;
   toastChecked.current=true;
   if(!takeSignedIn()||!firstAction||actionToastQuiet.has(view))return;
   loadChunk(loadActionToast).then(module=>module.showActionToast(state,locale,href=>router.push(href))).catch(()=>undefined);
  },[ready,status,firstAction,view,state,locale,router]);
  // The count is in the cart's name (a polite status line says each change, app/cart-announcer.tsx).
  const cartLabel=known||status==='guest'?modalWords.cart+shownCount:words.cart;
  // Saved items need an account: a guest's heart signs in first and comes back. The cart is open to guests (stage 6).
  const cartHref='/cart',favoritesHref=member?'/favorites':signInPath('/favorites');
  // A guest sent to sign-in by the cart tab still sees that tab lit (return_to=/cart), not the profile.
  const cartReturn=view==='login'&&signInReturn(here).startsWith('/cart');
  // Phones: one bottom bar for everyone. The centre "Ссылка" opens the paste-a-link sheet; without script it is the order page.
  const tabs:{href:string;key:string;Icon:typeof LayoutGrid;label:string;active:boolean}[]=[
    {href:'/',key:'catalog',Icon:House,label:words.home,active:view==='catalog'},
    {href:'/catalog',key:'products',Icon:LayoutGrid,label:words.catalog,active:view==='products'},
    {href:'/order-by-link',key:'link',Icon:Plus,label:nav.link,active:view==='link'||view==='batch'},
    {href:cartHref,key:'cart',Icon:ShoppingBag,label:words.cart,active:view==='cart'||view==='checkout'||(view==='login'&&cartReturn)},
    member?{href:'/account',key:'account',Icon:UserRound,label:nav.profile,active:profileViews.has(view)}
     :{href:signInPath(signInReturn(here)),key:'login',Icon:UserRound,label:nav.profile,active:view==='login'&&!cartReturn},
  ];
  // The other tabs are fetched while the phone is idle, so a tap on one opens it at once.
  useWarmLinks(tabs.filter(tab=>!tab.active&&tab.key!=='link'&&!tab.href.startsWith('/login')).map(tab=>tab.href));
  const navItems:[string,string,string][]=[['/catalog','products',nav.catalog],['/stores','stores',nav.stores],['/order-by-link','link',nav.buyByLink],['/delivery','delivery',nav.delivery]];
  function openLinkSheet(event:MouseEvent<HTMLAnchorElement>){
    if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button!==0)return;
    event.preventDefault();
    // On the order page with its own field in view, the button takes the visitor to that field instead of a second one.
    const field=view==='link'?document.getElementById('source-url'):null;
    if(field instanceof HTMLInputElement&&field.offsetParent){field.scrollIntoView({block:'center',behavior:'smooth'});field.focus({preventScroll:true});return}
    preloadLinkSheet();setLinkUsed(true);setLinkOpen(true);
  }
  function openSearch(event:MouseEvent<HTMLAnchorElement>){
    if(view==='products'){
      const field=document.getElementById('catalog-search-input');
      if(field){event.preventDefault();field.scrollIntoView({block:'center',behavior:'smooth'});field.focus({preventScroll:true});return}
    }
    try{sessionStorage.setItem(focusSearchKey,'1')}catch{/* private mode: the catalog opens without the focus */}
  }
  return <><ViewMark view={view}/><a className="skip-link" href="#main">{modalWords.skip}</a><ToasterSlot theme={theme==='dark'?'dark':theme==='light'?'light':'system'} label={pickLocale({ru:'Сообщения',uz:'Xabarlar',en:'Messages'},locale)}/>
  {/* Wide screens: logo · Каталог · Магазины · Купить по ссылке · Доставка · search · language · ♥ · cart · profile.
      Phones: logo · search field (the catalog's own on /catalog; none on the checkout) · language · bell; the bottom bar carries the rest (app/shell.css). */}
  {/* data-search="off": the checkout leaves the phone's field out; on the catalog and a store's page it is their search. */}
  <header className="site-header shell-header" data-search={view==='checkout'?'off':undefined}>
   <Link className="wordmark" href="/" aria-label={modalWords.homeLabel}>atlas<ArrowUpRight aria-hidden="true"/></Link>
   <nav className="shell-nav" aria-label={modalWords.navigation}>{navItems.map(([href,key,label])=><Link key={key} data-nav={key} className={key===view?'active':''} aria-current={key===view?'page':undefined} href={href}>{label}</Link>)}</nav>
   <HeaderSearch nav={nav}/>
   <div className="shell-actions">
    {(user?.operator||!!user?.permissions?.length)&&<Link className="operator-entry shell-operator" href="/admin" aria-label={modalWords.manage}><Settings2 size={18} aria-hidden="true"/><span>{modalWords.manage}</span></Link>}
    <Link className="shell-icon shell-search-icon" href="/catalog" aria-label={nav.search} onClick={openSearch}><Search size={20} aria-hidden="true"/></Link>
    <HeaderLanguage locale={locale} label={nav.language} themeLabel={nav.theme} onChange={setLocale}/>
    {supportUrl&&<a className="header-help shell-help" href={supportUrl} target="_blank" rel="noopener noreferrer" aria-label={`${nav.help} — Telegram`}><MessageCircle size={18} aria-hidden="true"/><span>{nav.help}</span></a>}
    {member&&<NotificationsPanel open={noticesOpen} onOpenChange={setNoticesOpen} label={modalWords.notifications} active={view==='notifications'}/>}
    <Link aria-label={modalWords.favorites} href={favoritesHref} className={'shell-icon shell-wide'+(view==='favorites'?' active':'')}><Heart size={20} aria-hidden="true"/></Link>
    <Link href={cartHref} className={'shell-cart shell-wide'+(view==='cart'||view==='checkout'?' active':'')} aria-label={cartLabel}><ShoppingBag size={18} aria-hidden="true"/><span className="shell-cart-label">{words.cart}</span>{(known||status==='guest')&&shownCount>0&&<b>{shownCount}</b>}</Link>
    {member?<span className="shell-wide"><ProfileMenu nav={nav} locale={locale} balance={walletAmount} attention={attention} documentsDot={passportNeeded} view={view}/></span>
     // A guest goes straight to sign-in and comes back to this page (the href is set on click, so the server and the browser render the same link).
     // On the sign-in page itself the button would lead to the same page: it is left out there.
     :view==='login'?null:<a className="shell-signin shell-wide" href={signInPath('/account')} onClick={event=>{event.currentTarget.href=signInPath(returnPath())}}>{nav.signin}</a>}
   </div>
  </header>
  <CartAnnouncer count={count} ready={ready} locale={locale}/>
  <GuestCartMerge/>
  {/* Phones hide the breadcrumb (app/shell.css); its JSON-LD stays for search engines. */}
  <main className={view==='catalog'?'site-main home-main':'site-main'} id="main" tabIndex={-1} data-view={view}>{publicViewPaths[view]&&<JsonLd data={crumb&&crumbPath?breadcrumbList([{name:words.home,path:'/'},{name:routeTitle(locale,view),path:publicViewPaths[view]},{name:crumb,path:crumbPath}],pageLang):breadcrumbs(locale,publicViewPaths[view],routeTitle(locale,view),pageLang,pageLanguageSet(publicViewPaths[view]))}/>}{view!=='catalog'&&<nav className="breadcrumb" aria-label={breadcrumbLabel[locale]}><Link href="/">{words.home}</Link><span aria-hidden="true">/</span>{crumb&&publicViewPaths[view]?<><Link href={publicViewPaths[view]}>{routeTitle(state.communication.language,view)}</Link><span aria-hidden="true">/</span><span className="breadcrumb-leaf" aria-current="page">{crumb}</span></>:<span aria-current="page">{routeTitle(state.communication.language,view)}</span>}</nav>}{error&&view==='catalog'&&<div className="notice error account-error" role="alert"><span>{error}</span><div><button type="button" className="text-button" onClick={()=>void refresh()}>{words.retry}</button>{!user&&<Link className="text-link" href="/account">{words.openSignIn}<ArrowRight size={16}/></Link>}</div></div>}
  {/* The cookie card's place in the order flow, so it never covers the controls a customer needs (29.11.2026): the server
      draws it here for a visitor who has not chosen, and the live card takes the inner slot at the same height (8.12.2026). */}
  {(view==='account'||view==='cart'||view==='link'||(view==='products'&&crumbPath?.startsWith('/catalog/p/')))&&<div className="page-consent-slot">{consentGhost}<div className="inline-consent-slot"/></div>}
  <AccessView view={view}>{children}</AccessView>
   <SiteFooter/></main>
  {/* Phones: one bottom bar for everyone, in the server HTML too: Главная · Каталог · Ссылка · Корзина · Профиль.
      A guest's profile tab signs in and comes back to this page; a session cookie gives the member's tab while the account loads. */}
  <nav className={'mobile-nav '+(member?'member':'guest')} aria-label={modalWords.navigation}>{tabs.map(({href,key,Icon,label,active})=>{
   const centre=key==='link',dot=key==='account'&&attention;
   return <Link href={href} key={key} data-tab={key} className={(centre?'mobile-nav-link':'')+(active?' active':'')} aria-current={active?'page':undefined}
    aria-label={key==='cart'?cartLabel:dot?`${label} — ${nav.needsAction}`:undefined} aria-haspopup={centre?'dialog':undefined}
    onClick={centre?openLinkSheet:undefined} onPointerDown={centre?preloadLinkSheet:undefined}>
    <span className="mobile-nav-icon"><Icon size={centre?24:22} strokeWidth={centre?2.4:1.9} aria-hidden="true"/>{dot&&<i className="shell-dot" aria-hidden="true"/>}</span><span className="mobile-nav-label">{label}</span>{key==='cart'&&(known||status==='guest')&&shownCount>0&&<b aria-hidden="true">{shownCount}</b>}</Link>})}</nav>
  {linkUsed&&<Suspense fallback={null}><LinkSheet open={linkOpen} onOpenChange={setLinkOpen} locale={locale} member={!!member}/></Suspense>}
</>;
}
