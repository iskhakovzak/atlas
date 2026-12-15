import type { Locale } from './i18n.ts';
import { withCyrillic } from './uz-cyrl.ts';

// Warnings on a product before it is ordered (owner, 15.12.2026, from the Pochtoy review): read from the title and the
// store's country only, so they work for every import without store-specific parsing. A warning explains a rule the
// customer would otherwise learn from a refusal or a return; it never blocks the order.

/** Appliances with a mains plug that US stores sell for 110–120 V (chargers, phones and laptops are 100–240 V and left out). */
const mainsAppliance = /\b(hair ?dryers?|blow ?dryers?|dryer brush|hot (?:air )?brush|airwrap|straighteners?|flat ?irons?|curling (?:irons?|wands?)|hair ?stylers?|kettles?|toasters?|blenders?|stand mixers?|juicers?|coffee (?:makers?|machines?)|espresso (?:makers?|machines?)|air ?fryers?|rice cookers?|slow cookers?|pressure cookers?|instant pot|microwaves?|space heaters?|humidifiers?|vacuum cleaners?)\b/i;
/** Perfume, sprays and aerosols: the carrier takes them up to 100 ml per box (the home FAQ answer on prohibited items). */
const sprayOrPerfume = /\b(eau de (?:parfum|toilette|cologne)|parfum|perfume|cologne|body mist|fragrance mist|hair mist|(?:hair|setting|body|face|sun|dry shampoo|deodorant) spray|aerosol|dry shampoo)\b/i;

export type ProductCaution = 'voltage' | 'spray';

/** Which warnings a product needs: mains voltage for a US appliance, the 100 ml rule for perfume and sprays. */
export function productCautions(product: { name: string; country?: string; facets?: { type?: string } }): ProductCaution[] {
  const out: ProductCaution[] = [];
  const us = (product.country ?? 'США') === 'США';
  if (us && mainsAppliance.test(product.name)) out.push('voltage');
  if (product.facets?.type === 'fragrance' || sprayOrPerfume.test(product.name)) out.push('spray');
  return out;
}

const copy = /*@__PURE__*/withCyrillic({
  ru: {
    voltage: 'Техника из США рассчитана на сеть 110–120 В, а в Ташкенте 220 В. Проверьте на корпусе или в характеристиках: если написано 100–240V, хватит переходника, иначе нужен трансформатор.',
    spray: 'Парфюм и спреи перевозчик принимает не больше 100 мл на одну коробку. Если флаконов несколько, считается общий объём.',
  },
  uz: {
    voltage: 'AQSh texnikasi 110–120 V tarmoq uchun mo‘ljallangan, Toshkentda esa 220 V. Korpus yoki tavsifni tekshiring: 100–240V deb yozilgan bo‘lsa, adapter yetarli, aks holda transformator kerak.',
    spray: 'Atir va spreylarni tashuvchi bitta qutiga 100 ml dan ko‘p qabul qilmaydi. Flakonlar bir nechta bo‘lsa, umumiy hajm hisoblanadi.',
  },
  en: {
    voltage: 'US appliances are made for 110–120 V mains, and Tashkent has 220 V. Check the label or the specifications: if it says 100–240V, a plug adapter is enough, otherwise you need a transformer.',
    spray: 'The carrier takes perfume and sprays up to 100 ml per box. With several bottles, the total volume counts.',
  },
});

/** The warning's text in the page's language. */
export const productCautionText = (caution: ProductCaution, locale: Locale) => copy[locale][caution];
