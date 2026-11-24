import {supportedLocale} from '../market/i18n.ts';

type SearchParams=Record<string,string|string[]|undefined>;
const trackingKeys=new Set(['gclid','dclid','gbraid','wbraid','fbclid','yclid','ysclid','msclkid']);

/** Keep one indexable sequence at the default sorting and page size. */
export function catalogPagingSeo(params:SearchParams,pageAvailable:boolean){
  const page=params.page;
  const lang=params.lang;
  const validPage=page===undefined || typeof page==='string'&&/^[1-9]\d{0,4}$/.test(page)&&Number(page)<=10_000;
  const validLang=lang===undefined || typeof lang==='string'&&Boolean(supportedLocale(lang));
  const clean=Object.keys(params).every(key=>key==='lang'||key==='page'||key.startsWith('utm_')||trackingKeys.has(key));
  const requested=typeof page==='string'?Number(page):1;
  const indexable=validPage&&validLang&&clean&&(requested===1||pageAvailable);
  return {indexable,path:indexable&&requested>1?`/catalog?page=${requested}`:'/catalog'};
}
