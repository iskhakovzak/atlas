"use client";
import { productTitle, titleOf } from "@/lib/market/product-name";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "@/components/site-link";
import { InfoTip } from "@/components/info-tip";
import { shownBrand } from "@/lib/importer/brand-name";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ClipboardList,
  FileText,
  Clock3,
  IdCard,
  Loader2,
  Package,
  Scale,
  Search,
  ShieldCheck,
  Wallet,
  Bell,
  CheckCheck,
  CreditCard,
  Info,
  MapPin,
  Mail,
  MessageCircle,
  MessageSquareText,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Truck,
  UserCheck,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { toast } from "@/lib/market/toast";
import { readableVariant } from "@/lib/market/nike-size-chart";
import { CopyText } from "./copy-text";
import { useMarket } from "@/lib/market/store";
import { removableRequest, testOrderGroup } from "@/lib/market/test-orders";
import { telegramPublicProfile } from "@/lib/auth/telegram-contact";
import { hasPermission } from "@/lib/market/access";
import { formatStorePrice } from "@/lib/market/store-price";
import { mergeQueueAccounts, operatorNextStep, operatorQueueTabs, operatorQueueTasks, operatorStepOverdue, orderIdleDays, queueMatches, queueSearchFields, slimQueueAccount, type OperatorQueueCounts, type OperatorQueueResponse, type OperatorQueueTask, type OperatorStepKey } from "@/lib/market/operator-queue";
import {
  balanceEntries,
  balanceOf,
  awaitsStoreShipping,
  canRecordManualBatchPayment,
  canSetBatchPaymentOnReceipt,
  canConfirmCustomsDuty,
  cancellationAmounts,
  canMarkPickupReady,
  deliveryAddressLine,
  hasCustomsPrepayment,
  isPaymentDueOnReceipt,
  parcelOrders,
  readyToWeigh,
  settle,
  orderPayable,
  pendingBatchPaymentAmount,
  orderNeedsOperatorAttention,
  orderInsuranceRate,
  standardDeliveryPerKgUsd,
  serviceDescription,
  serviceFeeForCountry,
  serviceTitle,
  type Pricing,
  type State,
  type Order,
  type ChangeRequest,
  type OrderIssueCategory,
  type OrderIssueStatus,
  type Notification,
  type Communication,
  type ServiceOffering,
  type WarehouseServiceRequest,
  customsHelpShare,
  legacyDeliverySpeed,
  parcelStageOf,
  deliveredStage,
  transitParcelOrders,
} from "@/lib/market/domain";
import type { Action } from "@/lib/market/actions";
import { noticeTarget, parcelPath } from "@/lib/market/notice-panel";
import { parcelReadyForPickup, parcelTracking } from "@/lib/market/parcels";
import { profileCopy } from "@/lib/market/profile-copy";
import { countries } from "@/lib/market/world";
import { localizedParcelStages, navCopy, type Locale } from "@/lib/market/i18n";
import {requestImport} from "@/lib/market/import-client";
import { homeCopy } from "@/lib/market/home-copy";
import { formatKg, formatPercent, formatSum, ruPlural } from "@/lib/market/format";
import { localizeLegacyStoredCopy, pickupReadyCopy, renderHistory, renderNoticeRow, renderNotification } from "@/lib/market/history-copy";
import { deliveryDaysFor, deliveryRegions, siteContent, type DeliveryRegion } from "@/lib/market/site-content";
import { groupOrders, groupStageText, groupStoreNames, isParcelServiceRequest, orderCustomerTotal, orderGroupCopy, parcelServicesFor, shipAddressText, storeGroupName, storeShortName, type OrderGroup, type ParcelServiceRequest } from "@/lib/market/order-groups";
import { countryLabel, formatDateTime, formatShortDate, itemCount, noticesCopy, orderCount } from "@/lib/market/customer-copy";
import { balanceCopy, ordersCopy } from "@/lib/market/account-copy";
import { allowanceMonth, countsTowardAllowance, monthOf, monthlyUsedFor, orderPerson } from "@/lib/market/allowance";
import { courierAllowanceUsd } from "@/lib/market/customs";
import { calcCopy } from "@/lib/market/calc-copy";
import { customsDutyAmount, usdText } from "./calc-summary";
import { Money } from "./money";
import { CustomerExtraCharge, ExtraChargeHistory, OperatorExtraCharges, insuranceShare } from "./order-extra-charges";
import {launchCopy} from '@/lib/market/launch-copy';
import {receiptPaymentAmount,receiptPaymentCopy} from '@/lib/market/receipt-payment-copy';
import { OperatorTelegramHint, TelegramSettingsRow } from "./telegram-notices-link";
import { PushSettingsRow } from "./push-toggle";
import { CustomerParcelClaim, OperatorParcelClaims } from "./parcel-claim";
import {
  PageHeading,
  Empty,
  LoadingCards,
  ProductImage,
} from "./market-ui";
import { Modal } from "./modal";
import { CostLines } from "./cost-lines";
import { OrderCheckoutBreakdown } from "./order-checkout-breakdown";
import { operatorCustomerPath } from "@/lib/market/operator-links";
import {withCyrillic,pickLocale,uzText} from '@/lib/market/uz-cyrl';
import {isUzbek} from '@/lib/market/i18n';
// Payments are simulated: the notice speaks of a placed request, never of a payment received.
// The provider note is said once, in the pay / доплата confirmation dialog; elsewhere only the payment status.
const storeShippingExtra = (o: Order) =>
  !o.storeShippingExtraApproved ? (o.storeShippingSettlement?.extra ?? 0) : 0;
const warehouseExtra = (o: Order) =>
  !o.extraApproved ? (o.settlement?.extra ?? 0) : 0;
// A duty assessment above the prepaid estimate needs the customer's approval for the difference.
const customsExtra = (o: Order) =>
  !o.customsExtraApproved ? (o.customsSettlement?.extra ?? 0) : 0;
const isExtra = (o: Order) =>
  !o.cancelled && Boolean(storeShippingExtra(o) || warehouseExtra(o) || customsExtra(o));
const extraAmount = (o: Order) => storeShippingExtra(o) || warehouseExtra(o) || customsExtra(o);
const customsWords = /*@__PURE__*/withCyrillic({
  ru: { over: "Пошлина больше предоплаты", confirm: "Подтвердить пошлину", title: "Начисление пошлины", description: "Введите сумму начисления в USD. Излишек учтётся на внутреннем балансе в пределах записанной оплаты. Доплату согласует покупатель.", actual: "Начисленная пошлина, USD", prepaid: "Предоплата пошлины", settled: (actual: string) => `В Atlas учтено начисление ${actual}.`, refund: (amount: string) => `Остаток ${amount} учтён на внутреннем балансе.`, extra: (amount: string) => `Доплата ${amount}`, saved: "Начисление пошлины учтено", helpTitle: "Таможню оформляет Atlas", helpDuty: (estimate: string) => `Поручение принято. Предоплата пошлины ≈ ${estimate}: после выпуска сверим с таможней — остаток вернём на баланс, доплата только с вашего согласия.`, helpNoDuty: "Поручение принято. Посылка в пределах лимита — пошлина не ожидается, декларацию подготовит Atlas." },
  uz: { over: "Boj oldindan to‘lovdan ko‘p", confirm: "Bojni tasdiqlash", title: "Hisoblangan boj", description: "Hisoblangan summani USD da kiriting. Ortiqcha summa ichki balansda qayd etilgan to‘lov doirasida hisobga olinadi. Qo‘shimcha to‘lovni xaridor tasdiqlaydi.", actual: "Hisoblangan boj, USD", prepaid: "Bojning oldindan to‘lovi", settled: (actual: string) => `Atlasda ${actual} miqdoridagi boj qayd etildi.`, refund: (amount: string) => `Qoldiq ${amount} ichki balansda hisobga olindi.`, extra: (amount: string) => `Qo‘shimcha to‘lov ${amount}`, saved: "Hisoblangan boj qayd etildi", helpTitle: "Bojxonani Atlas rasmiylashtiradi", helpDuty: (estimate: string) => `Topshiriq qabul qilindi. Boj oldindan to‘lovi ≈ ${estimate}: chiqarilgandan keyin bojxona bilan solishtiramiz — qoldiq balansga qaytadi, qo‘shimcha to‘lov faqat roziligingiz bilan.`, helpNoDuty: "Topshiriq qabul qilindi. Jo‘natma limit doirasida — boj kutilmaydi, deklaratsiyani Atlas tayyorlaydi." },
  en: { over: "Duty above the prepayment", confirm: "Confirm duty", title: "Duty assessment", description: "Enter the assessed amount in USD. Atlas records any excess in the internal balance up to the payment on record. The customer must approve any extra charge.", actual: "Duty assessed, USD", prepaid: "Duty prepaid", settled: (actual: string) => `Atlas recorded a duty assessment of ${actual}.`, refund: (amount: string) => `${amount} recorded in the internal balance.`, extra: (amount: string) => `Extra ${amount}`, saved: "Duty assessment recorded", helpTitle: "Atlas handles customs", helpDuty: (estimate: string) => `Request accepted. Duty prepaid ≈ ${estimate}: after release we settle it with customs — the rest returns to your balance, any extra only with your consent.`, helpNoDuty: "Request accepted. The parcel is within the allowance — no duty expected; Atlas prepares the declaration." },
});
// The operator's button on a parcel already on its way (1 November 2026): two stages set by hand, then delivery.
// The whole parcel moves at once, so the button says how many orders it moves (review, 1 November 2026).
const transitWords = /*@__PURE__*/withCyrillic({
  ru: { toCustoms: "Отметить: Таможня", toTashkent: "Отметить: В Ташкенте", orders: (n: number) => ` · ${n} ${ruPlural(n, ["заказ", "заказа", "заказов"])}`, customsFirst: "Сначала подтвердите пошлину, начисленную таможней: после неё станет доступно «Подтвердить доставку»." },
  uz: { toCustoms: "Belgilash: Bojxonada", toTashkent: "Belgilash: Toshkentda", orders: (n: number) => ` · ${n} ta buyurtma`, customsFirst: "Avval bojxona hisoblagan bojni tasdiqlang: shundan keyin «Yetkazib berishni tasdiqlash» ochiladi." },
  en: { toCustoms: "Mark: Customs", toTashkent: "Mark: In Tashkent", orders: (n: number) => ` · ${n} orders`, customsFirst: "Confirm the duty customs charged first: then “Confirm delivery” becomes available." },
});
/** At "В Ташкенте", an order whose customs Atlas handles waits for the duty before "Доставлен" (domain.ts advanceOrder). */
const dutyBeforeDelivery = (o: Order) =>
  !o.cancelled && o.status === 4 && o.transitStage === "tashkent" && hasCustomsPrepayment(o.quote) && (!o.customsSettlement || Boolean(o.customsSettlement.extra && !o.customsExtraApproved));
const pendingChange = (o: Order) => (o.changeRequests ?? []).some((request) => request.status === "pending");
const usd = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(n);
// Operator copy for weighing a store parcel as one shipment.
const weighWords: Record<Locale, { parcel: (ids: string) => string; together: (id: string) => string; waiting: (ids: string) => string; without: string; waitHint: string }> = /*@__PURE__*/withCyrillic({
  ru: { parcel: (ids) => `Одна посылка магазина: ${ids}. Вес и размеры — всей посылки; доставка распределится между заказами.`, together: (id) => `Взвешивается вместе с заказом ${id}.`, waiting: (ids) => `Ещё не готовы к взвешиванию (в пути или ждут решения): ${ids}.`, without: "Взвесить без них — их взвесят отдельно, когда они будут готовы", waitHint: "Посылку можно взвесить, когда все её заказы готовы, или без остальных." },
  uz: { parcel: (ids) => `Do‘konning bitta jo‘natmasi: ${ids}. Vazn va o‘lchamlar — butun jo‘natmaniki; yetkazib berish buyurtmalar o‘rtasida taqsimlanadi.`, together: (id) => `${id} buyurtmasi bilan birga tortiladi.`, waiting: (ids) => `Tortishga hali tayyor emas (yo‘lda yoki qaror kutmoqda): ${ids}.`, without: "Ularsiz tortish — tayyor bo‘lganda alohida tortiladi", waitHint: "Jo‘natmani barcha buyurtmalari tayyor bo‘lganda yoki qolganlarisiz tortish mumkin." },
  en: { parcel: (ids) => `One store parcel: ${ids}. Weight and dimensions are for the whole parcel; delivery is split between the orders.`, together: (id) => `Weighed together with order ${id}.`, waiting: (ids) => `Not ready to weigh yet (on the way or awaiting a decision): ${ids}.`, without: "Weigh without them — they are weighed separately once ready", waitHint: "The parcel can be weighed once all its orders are ready, or without the others." },
});
// The queue row's "whose move" line (operatorNextStep) and the facts the operator needs to buy the item at the store.
const opsStepCopy = /*@__PURE__*/withCyrillic({
  ru: { steps: { problem: "Ваш шаг: разобрать проблему", storeShipping: "Ваш шаг: доставка магазина", buyout: "Ваш шаг: выкуп", receive: "Ваш шаг: приёмка на склад", inspect: "Ваш шаг: осмотр на складе", service: "Ваш шаг: услуга склада", weigh: "Ваш шаг: взвесить", tracking: "Ваш шаг: трек-номер", ship: "Ваш шаг: отправить в Ташкент", toCustoms: "Ваш шаг: отметить «Таможня»", toTashkent: "Ваш шаг: отметить «В Ташкенте»", customs: "Ваш шаг: подтвердить пошлину", deliver: "Ваш шаг: подтвердить доставку", decision: "Ждёт ответа клиента", payment: "Ждёт оплаты клиента" } as Record<OperatorStepKey, string>, together: (id: string) => `Взвешивается вместе с ${id}`, days: (n: number) => `${n} дн.`, idle: (n: number) => `Последнее событие по заказу — ${n} дн. назад`, buyoutTitle: "Для выкупа", store: "Магазин", variant: "Вариант", price: "Цена в магазине при оформлении", each: "за 1 шт.", sku: "Артикул" },
  uz: { steps: { problem: "Sizning qadamingiz: muammoni hal qilish", storeShipping: "Sizning qadamingiz: do‘kon yetkazishi", buyout: "Sizning qadamingiz: xarid", receive: "Sizning qadamingiz: omborga qabul", inspect: "Sizning qadamingiz: omborda ko‘rik", service: "Sizning qadamingiz: ombor xizmati", weigh: "Sizning qadamingiz: tortish", tracking: "Sizning qadamingiz: trek-raqam", ship: "Sizning qadamingiz: Toshkentga jo‘natish", toCustoms: "Sizning qadamingiz: «Bojxonada» deb belgilash", toTashkent: "Sizning qadamingiz: «Toshkentda» deb belgilash", customs: "Sizning qadamingiz: bojni tasdiqlash", deliver: "Sizning qadamingiz: yetkazishni tasdiqlash", decision: "Mijoz javobini kutmoqda", payment: "Mijoz to‘lovini kutmoqda" } as Record<OperatorStepKey, string>, together: (id: string) => `${id} bilan birga tortiladi`, days: (n: number) => `${n} kun`, idle: (n: number) => `Buyurtmadagi oxirgi voqea — ${n} kun oldin`, buyoutTitle: "Xarid uchun", store: "Do‘kon", variant: "Variant", price: "Rasmiylashtirishdagi do‘kon narxi", each: "1 dona uchun", sku: "Artikul" },
  en: { steps: { problem: "Your step: resolve the issue", storeShipping: "Your step: store shipping", buyout: "Your step: buyout", receive: "Your step: receive at warehouse", inspect: "Your step: warehouse check", service: "Your step: warehouse service", weigh: "Your step: weigh", tracking: "Your step: tracking number", ship: "Your step: ship to Tashkent", toCustoms: "Your step: mark “Customs”", toTashkent: "Your step: mark “In Tashkent”", customs: "Your step: confirm duty", deliver: "Your step: confirm delivery", decision: "Waiting for customer reply", payment: "Waiting for customer payment" } as Record<OperatorStepKey, string>, together: (id: string) => `Weighed with ${id}`, days: (n: number) => `${n} d`, idle: (n: number) => `Last order event ${n} d ago`, buyoutTitle: "For buyout", store: "Store", variant: "Variant", price: "Store price at checkout", each: "per item", sku: "SKU" },
});
const operatorOrderCopy = /*@__PURE__*/withCyrillic({
  ru: {
    addTracking: "Добавить трек-номер", editTracking: "Изменить трек-номер", saveTracking: "Сохранить трек-номер", trackingSaved: "Трек-номер сохранён",
    trackingHint: "Перевозчик и номер появятся в посылке покупателя.", carrier: "Перевозчик", warehouse: "Код склада",
    search: "Номер заказа, трек, товар, имя, телефон или email", tools: "Команда, приёмка и заметки",
    manualPayment: "Покупатель подтверждает заявку в Telegram. После сверки оплаты отметьте её в Atlas.",
  },
  uz: {
    addTracking: "Trek raqamini qo‘shish", editTracking: "Trek raqamini o‘zgartirish", saveTracking: "Trek raqamini saqlash", trackingSaved: "Trek raqami saqlandi",
    trackingHint: "Tashuvchi va raqam xaridorning jo‘natmasida ko‘rinadi.", carrier: "Tashuvchi", warehouse: "Ombor kodi",
    search: "Buyurtma, trek, tovar, ism, telefon yoki email", tools: "Jamoa, qabul va eslatmalar",
    manualPayment: "Xaridor arizani Telegramda tasdiqlaydi. To‘lovni tekshirgach, uni Atlasda qayd eting.",
  },
  en: {
    addTracking: "Add tracking number", editTracking: "Edit tracking number", saveTracking: "Save tracking number", trackingSaved: "Tracking number saved",
    trackingHint: "The carrier and number appear in the customer’s parcel.", carrier: "Carrier", warehouse: "Warehouse code",
    search: "Order, tracking, item, name, phone or email", tools: "Team, receiving and notes",
    manualPayment: "The customer confirms the request in Telegram. Verify payment, then record it in Atlas.",
  },
});

/** The store's own price in its currency (lib/market/store-price.ts). */
const storePriceText = formatStorePrice;
const storeHost = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
/**
 * Older orders (no separate hold) credit a cheaper store delivery only up to the money recorded for the order:
 * show what actually reached the balance, never a refund that was not recorded.
 */
const storeShippingCredited = (entries: State["entries"], o: Order) => entries.find((entry) => entry.id === "store-shipping:" + o.id)?.amount ?? 0;
const storeShippingNotCredited: Record<Locale, (amount: string) => string> = /*@__PURE__*/withCyrillic({
  ru: (amount) => `Доставка дешевле резерва на ${amount}; оплата по заказу не записана — на баланс ничего не зачислено`,
  uz: (amount) => `Yetkazib berish zaxiradan ${amount} arzonroq; buyurtma bo‘yicha to‘lov qayd etilmagan — balansga hech narsa yozilmadi`,
  en: (amount) => `Delivery is ${amount} below the reserve; no payment is recorded for the order, so nothing was credited to the balance`,
});
// The customer's wording of the same case: calm, without "not recorded / nothing credited".
const storeShippingNoRefund: Record<Locale, (amount: string) => string> = /*@__PURE__*/withCyrillic({
  ru: (amount) => `Доставка дешевле резерва на ${amount}; заказ ещё не был оплачен — возвращать нечего`,
  uz: (amount) => `Yetkazib berish zaxiradan ${amount} arzonroq; buyurtma hali to‘lanmagan — qaytariladigan narsa yo‘q`,
  en: (amount) => `Delivery is ${amount} below the reserve; the order was not paid yet, so there is nothing to return`,
});
const lineCopy = /*@__PURE__*/withCyrillic({
  ru: { serviceOnly: "Подтверждение относится только к этой услуге.", intake: "Отметки склада после осмотра", dutyApproved: " — согласована" },
  uz: { serviceOnly: "Tasdiq faqat shu xizmatga tegishli.", intake: "Ko‘rikdan keyingi ombor belgilari", dutyApproved: " — kelishilgan" },
  en: { serviceOnly: "Approval applies only to this service.", intake: "Warehouse notes after inspection", dutyApproved: " — approved" },
});
const isoTime = (at: number) => new Date(at).toISOString();
// Dates here are numeric; browsers spell "uz-UZ" as "2026 M10 3", so Uzbek takes the same day.month.year as Russian.
const localeTag = (locale: Locale) => locale === "en" ? "en-US" : "ru-RU";
const kgText = (value: number, locale: Locale) => new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: 2 }).format(value);
/** The one "why" line of a доплата: weighing (actual vs estimated parcel weight), duty, or store delivery. */
function extraWhy(o: Order, siblings: readonly Order[], locale: Locale) {
  const t = orderGroupCopy[locale].pay;
  if (storeShippingExtra(o)) return t.whyStore;
  if (!warehouseExtra(o) || !o.settlement) return t.whyDuty;
  // A store parcel is weighed once: compare with the estimate of every line weighed together.
  const ids = o.settlement.parcelOrderIds ?? [o.id];
  const parcel = siblings.filter((item) => ids.includes(item.id));
  const estimated = parcel.length === ids.length ? parcel.reduce((sum, item) => sum + item.quote.weight, 0) : 0;
  const actual = o.settlement.chargeableWeight;
  return estimated > 0 && actual > estimated ? t.whyWeight(kgText(actual, locale), kgText(estimated, locale)) : t.whyWeightPlain;
}
/**
 * The store-delivery reserve of lines the manager still checks with the store: since 4 October 2026 a hold apart from
 * the order sum, earlier a reserve inside it. One text for a whole store parcel (amounts summed over its lines).
 */
function storeReserveText(lines: readonly Order[], locale: Locale): ReactNode {
  const ow = customerOrderCopy[locale];
  if (!lines.length) return null;
  if (lines.every((o) => o.quote.storeShippingHold !== undefined)) {
    const hold = lines.reduce((sum, o) => sum + (o.quote.storeShippingHold ?? 0), 0);
    return hold > 0 ? <>{calcCopy[locale].hold}: {formatSum(hold, locale)} — {calcCopy[locale].holdNote.toLocaleLowerCase(locale === "en" ? "en-US" : "ru-RU")}. {ow.beforeBuyout}</> : ow.reserveWaived;
  }
  const reserve = lines.reduce((sum, o) => sum + (o.quote.sourceShipping ?? 0), 0);
  return reserve ? <>{ow.reserveIncluded} {formatSum(reserve, locale)}. {ow.beforeBuyout}</> : ow.reserveWaived;
}
const groupCopyFor = (locale: Locale) => orderGroupCopy[locale];
const managerChecks = (o: Order) => !o.cancelled && o.status === 0 && awaitsStoreShipping(o);
const customerOrderCopy = /*@__PURE__*/withCyrillic({
  ru: {
    loginTitle: "Войдите, чтобы открыть заказы", loginDescription: "История покупок, фото и расчёты доступны в вашем профиле Atlas.", loginLabel: "Открыть вход", loading: "Загружаем заказы…", emptyTitle: "Здесь начнётся путь вашей покупки", emptyDescription: "Вставьте ссылку на товар — мы рассчитаем итог с доставкой в Ташкент.", choose: "Выбрать товар", filteredTitle: "В этом разделе пока пусто", filteredDescription: "Измените фильтр или поисковый запрос.", search: "Поиск заказа", source: "Источник товара", loadPhoto: "Загрузить фото из ссылки", loadingPhoto: "Загружаем…", checkoutTotal: "Сумма при оформлении", checkoutAt: "При оформлении", buyer: "Покупатель", cancelled: "Отменён", needDecision: "Нужно решение", extra: "Требуется доплата", awaitingPayment: "Ожидает оплаты", paymentWaiting: "Платёжный провайдер не подключён", paymentPaid: "Отметка сохранена в Atlas; провайдером не подтверждена", paymentRefunded: "Возврат отмечен во внутреннем балансе Atlas; перевода нет", paymentLine: "Платёж", noCharge: "Платёжный провайдер не подключён", providerPassed: "Платёжный провайдер не подключён", recordPayment: "Записать статус в Atlas", recipient: "Получатель", tracking: "Трек-номер", parcelRegistered: "Посылка зарегистрирована", warehouseDone: "Приёмка на складе завершена", warehouseProblem: "Склад зафиксировал проблему", received: "Получено", operations: "Операции", noOperations: "Дополнительные операции не назначены", agreements: "Согласования по заказу", pending: "НУЖНО РЕШЕНИЕ", approved: "ПОДТВЕРЖДЕНО", declined: "ОТКЛОНЕНО", reject: "Отклонить", confirm: "Подтвердить", managerChecking: "Менеджер подтверждает доставку у магазина", reserveIncluded: "В сумму заказа включён резерв", reserveWaived: "Резерв на доставку магазина не удержан. Если магазин возьмёт плату, доплата только с вашего согласия.", beforeBuyout: "Перед выкупом вы увидите подтверждённую стоимость.", managerConfirmed: "Менеджер подтвердил доставку магазина", actual: "Фактическая стоимость", reservedAtCheckout: "Резерв при оформлении", refundToBalance: "Вернули на баланс", extraApproved: "Доплата подтверждена", needApprove: "Нужно согласовать", reserveMatch: "Сумма совпала с резервом", balance: "Баланс", shippingOver: "Доставка превысила резерв", shippingCheaper: "Доставка оказалась дешевле", shippingRecalculated: "Доставка пересчитана", payableWeight: "Оплачиваемый вес", cost: "Стоимость", noExtra: "Доплата не требуется", checkExtra: "Проверить доплату", confirmStore: "Подтвердить доставку магазина", confirmBuyout: "Подтвердить выкуп", receiveWarehouse: "Принять на склад", weigh: "Взвесить и пересчитать", sendUzbekistan: "Отправить в Ташкент", confirmDelivery: "Подтвердить доставку", sendAfterApproval: "Отправка станет доступна после подтверждения в разделе «Мои заказы».", saveReceivingFirst: "Сначала сохраните приёмку товара в блоке оператора.", payFirst: "Выкуп станет доступен после подключения платёжного провайдера и подтверждения оплаты.", trackingFirst: "Перед отправкой добавьте перевозчика и трек-номер.", calculationHistory: "Расчёт и история", customsAccepted: "Таможенные условия приняты", balanceUsed: "Учтено во внутреннем балансе Atlas", actualWeight: "Фактический вес", dimensional: "Объёмный", cancelOrder: "Отменить заказ", storeModalTitle: "Доставка от магазина до склада", storeModalDescription: "Укажите фактическую итоговую стоимость в долларах. Если она ниже резерва, разница сразу вернётся покупателю на баланс.", actualStoreShipping: "Фактическая доставка магазина, USD", reserved: "Было заложено", saveRecalculate: "Подтвердить и пересчитать", warehouseModalTitle: "Взвешивание на складе", warehouseModalDescription: "Вес и размеры всей посылки, включая упаковку. Тариф зафиксирован в заказе.", dimensions: ["Фактический вес, кг", "Длина, см", "Ширина, см", "Высота, см"], volumeWeight: "Объёмный вес", paidShipping: "Было оплачено за доставку", afterWeighing: "После взвешивания", requestExtra: "Запросить доплату", returnBalance: "Зачислить во внутренний баланс Atlas", invalidValues: "Укажите корректные положительные значения.", confirmRecalculate: "Подтвердить перерасчёт", cancelTitle: "Отменить заказ до выкупа?", paymentTitle: "Записать статус оплаты в Atlas?", extraTitle: "Подтвердить сумму доплаты?", cancelDescription: "Заказ будет отменён, сумма вернётся на баланс Atlas. С баланса её можно вернуть только на карту, с которой вы платили.", paymentDescription: "Действие изменит только статус заказа в Atlas. Платёжный провайдер не подключён: деньги не списываются, подтверждения банка нет.", extraDescription: "Подтверждение сохранит сумму для дальнейшего согласования. Платёжный провайдер не подключён, деньги не списываются.", refund: "Вернётся на баланс Atlas", paymentStatusLabel: "Статус оплаты в Atlas", toPay: "К доплате", back: "Назад", saveChanges: "Изменения сохранены", saving: "Сохраняем…", statusUpdated: "Статус заказа обновлён", photoUpdated: "Фото заказа обновлено"
  },
  uz: {
    loginTitle: "Buyurtmalarni ochish uchun kiring", loginDescription: "Xaridlar tarixi, rasmlar va hisob-kitoblar Atlas profilingizda mavjud.", loginLabel: "Kirishni ochish", loading: "Buyurtmalar yuklanmoqda…", emptyTitle: "Xaridingiz yo‘li shu yerda boshlanadi", emptyDescription: "Tovar havolasini kiriting — Toshkentgacha yetkazish bilan yakuniy summani hisoblaymiz.", choose: "Tovar tanlash", filteredTitle: "Bu bo‘lim hozircha bo‘sh", filteredDescription: "Filtr yoki qidiruv so‘rovini o‘zgartiring.", search: "Buyurtmani qidirish", source: "Tovar manbasi", loadPhoto: "Havoladan rasm yuklash", loadingPhoto: "Yuklanmoqda…", checkoutTotal: "Rasmiylashtirish summasi", checkoutAt: "Rasmiylashtirishda", buyer: "Xaridor", cancelled: "Bekor qilingan", needDecision: "Qaror kerak", extra: "Qo‘shimcha to‘lov kerak", awaitingPayment: "To‘lov kutilmoqda", paymentWaiting: "To‘lov provayderi ulanmagan", paymentPaid: "Atlasda qayd etildi; to‘lov provayderi tasdiqlamagan", paymentRefunded: "Qaytarish Atlas ichki balansida qayd etildi; pul o‘tkazilmadi", paymentLine: "To‘lov", noCharge: "To‘lov provayderi ulanmagan", providerPassed: "To‘lov provayderi ulanmagan", recordPayment: "To‘lov holatini Atlasda qayd etish", recipient: "Qabul qiluvchi", tracking: "Kuzatuv raqami", parcelRegistered: "Jo‘natma ro‘yxatga olindi", warehouseDone: "Omborda qabul qilish yakunlandi", warehouseProblem: "Ombor muammo qayd etdi", received: "Qabul qilindi", operations: "Amallar", noOperations: "Qo‘shimcha amallar tayinlanmagan", agreements: "Buyurtma bo‘yicha kelishuvlar", pending: "QAROR KERAK", approved: "TASDIQLANGAN", declined: "RAD ETILGAN", reject: "Rad etish", confirm: "Tasdiqlash", managerChecking: "Menejer do‘kon yetkazishini do‘kondan tasdiqlamoqda", reserveIncluded: "Buyurtma summasiga zaxira kiritilgan", reserveWaived: "Do‘kon yetkazishi uchun zaxira ushlanmagan. Do‘kon haq olsa, qo‘shimcha to‘lov faqat roziligingiz bilan.", beforeBuyout: "Xariddan oldin tasdiqlangan narxni ko‘rasiz.", managerConfirmed: "Menejer do‘kon yetkazishini tasdiqladi", actual: "Haqiqiy summa", reservedAtCheckout: "Rasmiylashtirishdagi zaxira", refundToBalance: "Balansga qaytarildi", extraApproved: "Qo‘shimcha to‘lov tasdiqlandi", needApprove: "Kelishish kerak", reserveMatch: "Summa zaxiraga teng", balance: "Balans", shippingOver: "Yetkazish zaxiradan oshdi", shippingCheaper: "Yetkazish arzonroq chiqdi", shippingRecalculated: "Yetkazish qayta hisoblandi", payableWeight: "Hisoblanadigan vazn", cost: "Narx", noExtra: "Qo‘shimcha to‘lov talab qilinmaydi", checkExtra: "Qo‘shimcha to‘lovni tekshirish", confirmStore: "Do‘kon yetkazib berishini tasdiqlash", confirmBuyout: "Xaridni tasdiqlash", receiveWarehouse: "Omborga qabul qilish", weigh: "Tortish va qayta hisoblash", sendUzbekistan: "Toshkentga jo‘natish", confirmDelivery: "Yetkazib berishni tasdiqlash", sendAfterApproval: "Jo‘natish «Buyurtmalarim» bo‘limida tasdiqlangandan keyin mavjud bo‘ladi.", saveReceivingFirst: "Avval operator blokida tovar qabulini saqlang.", payFirst: "Xarid to‘lov provayderi ulanib, to‘lovni tasdiqlagandan keyin mavjud bo‘ladi.", trackingFirst: "Jo‘natishdan oldin tashuvchi va kuzatuv raqamini kiriting.", calculationHistory: "Hisob-kitob va tarix", customsAccepted: "Bojxona shartlari qabul qilindi", balanceUsed: "Atlas ichki balansida hisobga olindi", actualWeight: "Haqiqiy vazn", dimensional: "Hajmiy", cancelOrder: "Buyurtmani bekor qilish", storeModalTitle: "Do‘kondan omborgacha yetkazib berish", storeModalDescription: "Dollar hisobidagi yakuniy haqiqiy summani kiriting. Zaxiradan kam bo‘lsa, farq xaridor balansiga qaytariladi.", actualStoreShipping: "Do‘konning haqiqiy yetkazib berishi, USD", reserved: "Kiritilgan zaxira", saveRecalculate: "Tasdiqlash va qayta hisoblash", warehouseModalTitle: "Omborda tortish", warehouseModalDescription: "Qadoq bilan birga jo‘natmaning vazni va o‘lchamlari. Tarif buyurtmada qayd etilgan.", dimensions: ["Haqiqiy vazn, kg", "Uzunlik, sm", "Eni, sm", "Balandlik, sm"], volumeWeight: "Hajmiy vazn", paidShipping: "Yetkazish uchun to‘langan", afterWeighing: "Tortishdan keyin", requestExtra: "Qo‘shimcha to‘lov so‘rash", returnBalance: "Atlas ichki balansiga qayd etish", invalidValues: "Musbat qiymatlarni to‘g‘ri kiriting.", confirmRecalculate: "Qayta hisoblashni tasdiqlash", cancelTitle: "Xariddan oldin buyurtma bekor qilinsinmi?", paymentTitle: "To‘lov holatini Atlasda qayd etasizmi?", extraTitle: "Qo‘shimcha to‘lov summasini tasdiqlaysizmi?", cancelDescription: "Buyurtma bekor qilinadi, summa Atlas balansiga qaytadi. Balansdan faqat to‘lov qilingan kartaga qaytarish mumkin.", paymentDescription: "Bu amal faqat Atlasdagi buyurtma holatini o‘zgartiradi. To‘lov provayderi ulanmagan: pul yechilmaydi, bank tasdig‘i olinmaydi.", extraDescription: "Tasdiq summa bo‘yicha kelishuvni qayd etadi. To‘lov provayderi ulanmagan, pul yechilmaydi.", refund: "Atlas balansiga qaytadi", paymentStatusLabel: "Atlasda qayd etilgan to‘lov", toPay: "Qo‘shimcha to‘lov", back: "Ortga", saveChanges: "O‘zgarishlar saqlandi", saving: "Saqlanmoqda…", statusUpdated: "Buyurtma holati yangilandi", photoUpdated: "Buyurtma rasmi yangilandi"
  },
  en: {
    loginTitle: "Sign in to open your orders", loginDescription: "Purchase history, photos and calculations are available in your Atlas profile.", loginLabel: "Open sign in", loading: "Loading orders…", emptyTitle: "Your purchase journey starts here", emptyDescription: "Paste a product link — we’ll calculate the total with delivery to Tashkent.", choose: "Choose an item", filteredTitle: "Nothing in this section yet", filteredDescription: "Change the filter or search query.", search: "Search orders", source: "Product source", loadPhoto: "Load photo from link", loadingPhoto: "Loading…", checkoutTotal: "Checkout total", checkoutAt: "At checkout", buyer: "Buyer", cancelled: "Cancelled", needDecision: "Decision needed", extra: "Additional payment needed", awaitingPayment: "Awaiting payment", paymentWaiting: "Payment provider not connected", paymentPaid: "Recorded in Atlas; not confirmed by a payment provider", paymentRefunded: "Refund recorded in Atlas internal balance; no transfer was made", paymentLine: "Payment", noCharge: "Payment provider is not connected", providerPassed: "Payment provider is not connected", recordPayment: "Record payment status in Atlas", recipient: "Recipient", tracking: "Tracking number", parcelRegistered: "Parcel registered", warehouseDone: "Warehouse intake complete", warehouseProblem: "Warehouse flagged an issue", received: "Received", operations: "Operations", noOperations: "No extra operations assigned", agreements: "Order approvals", pending: "DECISION NEEDED", approved: "APPROVED", declined: "DECLINED", reject: "Decline", confirm: "Approve", managerChecking: "A manager is confirming store delivery with the store", reserveIncluded: "A reserve is included in the order", reserveWaived: "No store-delivery reserve was held. If the store charges, any extra payment needs your consent.", beforeBuyout: "You will see the confirmed amount before purchase.", managerConfirmed: "Manager confirmed store shipping", actual: "Actual amount", reservedAtCheckout: "Checkout reserve", refundToBalance: "Refunded to balance", extraApproved: "Additional payment approved", needApprove: "Approval needed", reserveMatch: "Amount matched the reserve", balance: "Balance", shippingOver: "Shipping exceeded the reserve", shippingCheaper: "Shipping was lower", shippingRecalculated: "Shipping recalculated", payableWeight: "Chargeable weight", cost: "Cost", noExtra: "No additional payment required", checkExtra: "Review additional payment", confirmStore: "Confirm store shipping", confirmBuyout: "Confirm purchase", receiveWarehouse: "Receive at warehouse", weigh: "Weigh and recalculate", sendUzbekistan: "Ship to Tashkent", confirmDelivery: "Confirm delivery", sendAfterApproval: "Shipping becomes available after approval in My orders.", saveReceivingFirst: "Save the warehouse intake in the operator block first.", payFirst: "Purchase becomes available after a payment provider is connected and confirms payment.", trackingFirst: "Add a carrier and tracking number before shipping.", calculationHistory: "Calculation and history", customsAccepted: "Customs terms accepted", balanceUsed: "Accounted for in Atlas internal balance", actualWeight: "Actual weight", dimensional: "Dimensional", cancelOrder: "Cancel order", storeModalTitle: "Store-to-warehouse shipping", storeModalDescription: "Enter the final actual amount in USD. If it is below the reserve, the difference is returned to the customer balance.", actualStoreShipping: "Actual store shipping, USD", reserved: "Reserved", saveRecalculate: "Confirm and recalculate", warehouseModalTitle: "Warehouse weighing", warehouseModalDescription: "Parcel weight and dimensions including packaging. The tariff is recorded on the order.", dimensions: ["Actual weight, kg", "Length, cm", "Width, cm", "Height, cm"], volumeWeight: "Dimensional weight", paidShipping: "Shipping paid", afterWeighing: "After weighing", requestExtra: "Request additional payment", returnBalance: "Record in Atlas internal balance", invalidValues: "Enter valid positive values.", confirmRecalculate: "Confirm recalculation", cancelTitle: "Cancel before purchase?", paymentTitle: "Record payment status in Atlas?", extraTitle: "Approve the additional amount?", cancelDescription: "The order will be cancelled and the amount returned to your Atlas balance. It can be refunded only to the card you paid with.", paymentDescription: "This only updates the order status in Atlas. No payment provider is connected, so no money is charged and no bank confirmation is received.", extraDescription: "This records the amount for follow-up only. No payment provider is connected and no money is charged.", refund: "Returns to your Atlas balance", paymentStatusLabel: "Payment status in Atlas", toPay: "To pay", back: "Back", saveChanges: "Changes saved", saving: "Saving…", statusUpdated: "Order status updated", photoUpdated: "Order photo updated"
  }
} as const);
const customerOrderDisclosureCopy = /*@__PURE__*/withCyrillic({
  ru: {paymentWaiting:'Оплата ожидается',paymentPaid:'В Atlas записана отметка; платёж не подтверждён провайдером',paymentRefunded:'Возврат учтён во внутреннем балансе Atlas',providerPassed:'Платёжный провайдер не подключён',recordPayment:'Отметить оплату в Atlas',payFirst:'Выкуп станет доступен после подключения оплаты и её подтверждения провайдером.',balanceUsed:'Учтено по внутреннему балансу Atlas',returnBalance:'Вернуть на внутренний баланс',cancelDescription:'Заказ будет отменён, а внутренняя запись баланса пересчитана. Внешний перевод не выполняется.',paymentTitle:'Записать отметку об оплате?',paymentDescription:'Действие изменит только статус заказа в Atlas. Платёжный провайдер не подключён: деньги не списываются, подтверждения банка нет.',extraTitle:'Подтвердить сумму доплаты?',extraDescription:'Это подтверждает сумму для согласования. Оплата на сайте не подключена — деньги не списываются.',refund:'К зачислению на внутренний баланс',paymentStatusLabel:'Отметка оплаты в Atlas'},
  uz: {paymentWaiting:'To‘lov kutilmoqda',paymentPaid:'Atlasda qayd yozildi; to‘lov provayder tomonidan tasdiqlanmagan',paymentRefunded:'Qaytarish Atlas ichki balansida qayd etildi',providerPassed:'To‘lov provayderi ulanmagan',recordPayment:'To‘lovni Atlasda qayd etish',payFirst:'Xarid to‘lov provayderi ulanib, to‘lov tasdiqlangandan keyin mavjud bo‘ladi.',balanceUsed:'Atlas ichki balansida hisobga olindi',returnBalance:'Ichki balansga qaytarish',cancelDescription:'Buyurtma bekor qilinadi va ichki balans qayta hisoblanadi. Tashqi pul o‘tkazmasi bajarilmaydi.',paymentTitle:'To‘lov belgisini qayd etasizmi?',paymentDescription:'Bu amal faqat Atlasdagi buyurtma holatini o‘zgartiradi. To‘lov provayderi ulanmagan: pul yechilmaydi va bank tasdig‘i olinmaydi.',extraTitle:'Qo‘shimcha to‘lov summasini tasdiqlaysizmi?',extraDescription:'Bu summa kelishuv uchun tasdiqlanadi. Saytda to‘lov ulanmagan — pul yechilmaydi.',refund:'Ichki balansga yoziladigan summa',paymentStatusLabel:'Atlasdagi to‘lov qaydi'},
  en: {paymentWaiting:'Payment pending',paymentPaid:'Recorded in Atlas; not confirmed by a payment provider',paymentRefunded:'Refund recorded in Atlas internal balance',providerPassed:'Payment provider is not connected',recordPayment:'Record payment status in Atlas',payFirst:'Purchase is available after a payment provider is connected and confirms payment.',balanceUsed:'Accounted for in Atlas internal balance',returnBalance:'Return to internal balance',cancelDescription:'The order will be cancelled and the internal balance entry recalculated. No external transfer is made.',paymentTitle:'Record a payment status?',paymentDescription:'This only updates the order status in Atlas. No payment provider is connected, so no money is charged and no bank confirmation is received.',extraTitle:'Approve the additional amount?',extraDescription:'This confirms the amount for approval. Online payment is not connected — no money is charged.',refund:'To internal balance',paymentStatusLabel:'Payment status in Atlas'},
} as const);
const customerOrderEmptyCopy = /*@__PURE__*/withCyrillic({
  ru: 'Вставьте ссылку на товар — мы рассчитаем итог с доставкой в Ташкент.',
  uz: 'Tovar havolasini kiriting — Toshkentgacha yetkazish bilan yakuniy summani hisoblaymiz.',
  en: 'Paste a product link — we’ll calculate the total with delivery to Tashkent.',
} as const);
type OperationsAccount = OperatorQueueResponse["accounts"][number];
const operatorPhoneHref = (value: string | undefined) => {
  const phone = value?.trim().replace(/[^\d+]/g, "") ?? "";
  return /^\+?\d{8,15}$/.test(phone) ? `tel:${phone}` : undefined;
};
function OperatorDelivery({ order, locale }: { order: Order; locale: Locale }) {
  const address = order.delivery;
  if (!address) return null;
  const phone = operatorPhoneHref(address.phone);
  return <section className="ops-delivery-address" aria-label={operationsCopy[locale].delivery}>
    <MapPin size={18} aria-hidden="true" />
    <div>
      <b>{operationsCopy[locale].delivery}</b>
      <p>{address.recipient}</p>
      <p>{deliveryAddressLine(address)}</p>
      {phone ? <a className="text-link" href={phone}>{address.phone}</a> : address.phone && <p>{address.phone}</p>}
      {address.comment && <small>{address.comment}</small>}
    </div>
    <CopyText what="address" locale={locale} text={shipAddressText(address)} />
  </section>;
}
function OrderTelegramLink({username,locale}:{username:string;locale:Locale}) {
  const href=telegramPublicProfile(username);
  if(!href)return null;
  return <a className="ops-telegram-link" href={href} target="_blank" rel="noopener noreferrer">
    <MessageCircle size={15} aria-hidden="true"/>
    <span>@{username}</span>
    <span>{operationsCopy[locale].writeTelegram}</span>
    <ArrowUpRight size={14} aria-hidden="true"/>
  </a>;
}
function OperatorOrderContacts({order,account,locale}:{order:Order;account:OperationsAccount|undefined;locale:Locale}) {
  if (!account) return null;
  const copy=pickLocale({
    ru:{title:"Контакты заказа",buyer:"Покупатель · аккаунт",email:"Email аккаунта",profilePhone:"Телефон в профиле",recipient:"Получатель по заказу",recipientPhone:"Телефон получателя",notVerified:"Указан в профиле · не подтверждён",missing:"Не указан",call:"Позвонить",write:"Написать"},
    uz:{title:"Buyurtma kontaktlari",buyer:"Xaridor · akkaunt",email:"Akkaunt emaili",profilePhone:"Profildagi telefon",recipient:"Buyurtma oluvchisi",recipientPhone:"Oluvchi telefoni",notVerified:"Profilda ko‘rsatilgan · tasdiqlanmagan",missing:"Ko‘rsatilmagan",call:"Qo‘ng‘iroq qilish",write:"Yozish"},
    en:{title:"Order contacts",buyer:"Purchaser · account",email:"Account email",profilePhone:"Profile phone",recipient:"Order recipient",recipientPhone:"Recipient phone",notVerified:"Listed in profile · not verified",missing:"Not provided",call:"Call",write:"Email"},
  }, locale);
  const username=account.telegramByOrder?.[order.id];
  const email=account.id.replace(/^email:/i,"");
  const validEmail=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?email:"";
  const profilePhone=account.state.communication.phone?.trim()||"";
  const recipientPhone=order.delivery?.phone?.trim()||"";
  const profileTel=operatorPhoneHref(profilePhone);
  const recipientTel=operatorPhoneHref(recipientPhone);
  const mailto=validEmail?`mailto:${validEmail}?subject=${encodeURIComponent(`Atlas — ${order.id}`)}`:undefined;
  return <section className="operator-contact-panel" aria-label={copy.title}>
    <span className="eyebrow">{copy.title}</span>
    <div className="operator-contact-grid">
      <div className="operator-contact-person">
        <b>{copy.buyer}</b>
        <strong>{account.name}</strong>
        {account.telegramByOrder && (username
          ? <div className="operator-contact-actions">
              <OrderTelegramLink username={username} locale={locale}/>
              <CopyText text={'@'+username} locale={locale} what="telegramUsername"/>
            </div>
          : <span className="operator-contact-detail">{operationsCopy[locale].missingTelegram}</span>)}
        <span className="operator-contact-detail">{copy.email}: {validEmail||copy.missing}</span>
        <span className="operator-contact-detail">{copy.profilePhone}: {profilePhone||copy.missing}{profilePhone&&<small>{copy.notVerified}</small>}</span>
        <div className="operator-contact-actions">
          {mailto&&<a className="btn secondary" href={mailto}><Mail size={16}/>{copy.write}</a>}
          {profileTel&&<a className="btn secondary" href={profileTel}><Phone size={16}/>{copy.call}</a>}
        </div>
      </div>
      <div className="operator-contact-person">
        <b>{copy.recipient}</b>
        <strong>{order.delivery?.recipient||copy.missing}</strong>
        <span className="operator-contact-detail">{copy.recipientPhone}: {recipientPhone||copy.missing}</span>
        <div className="operator-contact-actions">
          {recipientTel&&<a className="btn secondary" href={recipientTel}><Phone size={16}/>{copy.call}</a>}
        </div>
      </div>
    </div>
  </section>;
}
const atlasCreditForOrder = (account: OperationsAccount | undefined, orderId: string) =>
  account?.state.entries.reduce(
    (total, entry) => entry.orderId === orderId && entry.credit === "customer-credit"
      ? total + entry.amount
      : total,
    0,
  ) ?? 0;

const orderIssueWords = /*@__PURE__*/withCyrillic({
  ru: {
    title: "Проблема / возврат", intro: "Зафиксируйте причину и следующий шаг. Предлагаемая сумма — только для разбора: платёж и баланс не меняются.",
    category: "Причина", categories: { stalled: "Заказ задержан", merchant: "Проблема магазина", payment: "Платёж или сумма", warehouse: "Склад или товар", delivery: "Доставка", other: "Другое" },
    status: "Статус случая", statuses: { open: "Открыт", investigating: "Проверяем", "waiting-customer": "Ждём покупателя", "waiting-merchant": "Ждём магазин / перевозчика", "refund-review": "Проверяем возврат", resolved: "Решён" },
    refund: "Предложенная сумма возврата, сум", refundHint: "Не является возвратом средств и не меняет статус платежа.", save: "Сохранить разбор", saving: "Сохраняем…", saved: "Разбор случая сохранён", invalid: "Введите целую сумму от 0 до 100 000 000 сум или оставьте поле пустым.", history: "История случая", noHistory: "Изменений пока нет.", noAmount: "Сумма не предлагалась", messages: "Уведомления по заказу в кабинете покупателя",
  },
  uz: {
    title: "Muammo / qaytarish ishi", intro: "Sabab va keyingi qadamni qayd eting. Taklif qilingan summa faqat ko‘rib chiqish uchun: to‘lov va balans o‘zgarmaydi.",
    category: "Sabab", categories: { stalled: "Buyurtma kechikdi", merchant: "Do‘kon muammosi", payment: "To‘lov yoki summa", warehouse: "Ombor yoki tovar", delivery: "Yetkazib berish", other: "Boshqa" },
    status: "Ish holati", statuses: { open: "Ochiq", investigating: "Tekshirilmoqda", "waiting-customer": "Xaridor kutilmoqda", "waiting-merchant": "Do‘kon / tashuvchi kutilmoqda", "refund-review": "Qaytarish tekshirilmoqda", resolved: "Hal qilindi" },
    refund: "Taklif qilingan qaytarish summasi, so‘m", refundHint: "Bu mablag‘ni qaytarish emas va to‘lov holatini o‘zgartirmaydi.", save: "Ko‘rib chiqishni saqlash", saving: "Saqlanmoqda…", saved: "Ish qaydi saqlandi", invalid: "0–100 000 000 so‘m oralig‘ida butun summa kiriting yoki maydonni bo‘sh qoldiring.", history: "Ish tarixi", noHistory: "Hali o‘zgarishlar yo‘q.", noAmount: "Summa taklif qilinmagan", messages: "Xaridor kabinetidagi buyurtma bildirishnomalari",
  },
  en: {
    title: "Problem / refund case", intro: "Record the cause and next step. Any amount is a proposal for review only; payment and balance remain unchanged.",
    category: "Issue type", categories: { stalled: "Order delayed", merchant: "Store issue", payment: "Payment or amount", warehouse: "Warehouse or item", delivery: "Delivery", other: "Other" },
    status: "Case status", statuses: { open: "Open", investigating: "Investigating", "waiting-customer": "Waiting for customer", "waiting-merchant": "Waiting for store / carrier", "refund-review": "Refund under review", resolved: "Resolved" },
    refund: "Proposed refund amount, UZS", refundHint: "This does not issue a refund or change the payment status.", save: "Save case update", saving: "Saving…", saved: "Case update saved", invalid: "Enter a whole amount from 0 to 100,000,000 UZS, or leave the field empty.", history: "Case history", noHistory: "No changes recorded yet.", noAmount: "No amount proposed", messages: "Order notifications in the customer account",
  },
} as const);

function OrderIssueCasePanel({ order, notifications, run, locale }: {
  order: Order; notifications: Notification[]; run: (action: Action) => Promise<boolean>; locale: Locale;
}) {
  const [category, setCategory] = useState<OrderIssueCategory>(order.issueCase?.category ?? "stalled");
  const [status, setStatus] = useState<OrderIssueStatus>(order.issueCase?.status ?? "open");
  const [proposedRefund, setProposedRefund] = useState(order.issueCase?.proposedRefund === undefined ? "" : String(order.issueCase.proposedRefund));
  const [busy, setBusy] = useState(false);
  // Soum sums in the screen language ("сум" / "so‘m" / "UZS"), as on the customer pages.
  const money = (amount: number) => formatSum(amount, locale);
  const words = orderIssueWords[locale];
  const categoryLabels: Record<OrderIssueCategory, string> = words.categories;
  const statusLabels: Record<OrderIssueStatus, string> = words.statuses;
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const amount = proposedRefund.trim() === "" ? undefined : Number(proposedRefund);
    if (amount !== undefined && (!Number.isSafeInteger(amount) || amount < 0 || amount > 100_000_000)) { toast.error(words.invalid); return; }
    setBusy(true);
    try { if (await run({ type: "order-issue-update", id: order.id, category, status, proposedRefund: amount })) toast.success(words.saved); }
    finally { setBusy(false); }
  }
  return <section className="warehouse-service-ops order-issue-case">
    <h3>{words.title}</h3><p className="micro">{words.intro}</p>
    <form onSubmit={(event) => void save(event)}>
      <div className="two-fields">
        <div className="field"><label htmlFor={`issue-category-${order.id}`}>{words.category}</label><select id={`issue-category-${order.id}`} value={category} onChange={(event) => setCategory(event.target.value as OrderIssueCategory)}>{(Object.keys(categoryLabels) as OrderIssueCategory[]).map((value) => <option key={value} value={value}>{categoryLabels[value]}</option>)}</select></div>
        <div className="field"><label htmlFor={`issue-status-${order.id}`}>{words.status}</label><select id={`issue-status-${order.id}`} value={status} onChange={(event) => setStatus(event.target.value as OrderIssueStatus)}>{(Object.keys(statusLabels) as OrderIssueStatus[]).map((value) => <option key={value} value={value}>{statusLabels[value]}</option>)}</select></div>
      </div>
      <div className="field"><label htmlFor={`issue-refund-${order.id}`}>{words.refund}</label><input id={`issue-refund-${order.id}`} type="number" min="0" max="100000000" step="1" inputMode="numeric" value={proposedRefund} onChange={(event) => setProposedRefund(event.target.value)} /><small>{words.refundHint}</small></div>
      <button className="btn secondary" disabled={busy}>{busy ? words.saving : words.save}</button>
    </form>
    {order.issueCase?.history.length ? <div className="staff-notes"><h4>{words.history}</h4><ol className="history-list">{[...order.issueCase.history].reverse().slice(0, 5).map((entry) => <li key={entry.id}><time>{new Date(entry.at).toLocaleString(localeTag(locale))}</time><span>{categoryLabels[entry.category]} · {statusLabels[entry.status]}</span><span>{entry.proposedRefund === undefined ? words.noAmount : `${words.refund}: ${money(entry.proposedRefund)}`}</span></li>)}</ol></div> : <p className="micro">{words.noHistory}</p>}
    {!!notifications.length && <details className="order-issue-notification-history"><summary>{words.messages} · {notifications.length}</summary><ol className="history-list">{notifications.slice(0, 5).map((item) => <li key={item.id}><time>{new Date(item.at).toLocaleString(localeTag(locale))}</time><span><b>{item.title}</b></span><span>{item.message}</span></li>)}</ol></details>}
  </section>;
}

function OperatorTrackingEditor({ order, locale, run, onClose }: {
  order: Order;
  locale: Locale;
  run: (action: Action) => Promise<boolean>;
  onClose: () => void;
}) {
  const c = operatorOrderCopy[locale], ow = customerOrderCopy[locale];
  const [carrier, setCarrier] = useState(order.parcel?.carrier ?? "");
  const [trackingNumber, setTrackingNumber] = useState(order.parcel?.trackingNumber ?? "");
  const [warehouseCode, setWarehouseCode] = useState(order.parcel?.warehouseCode ?? "");
  const [saving, setSaving] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      if (await run({ type: "parcel-set", id: order.id, carrier: carrier.trim(), trackingNumber: trackingNumber.trim(), warehouseCode: warehouseCode.trim() })) {
        toast.success(c.trackingSaved);
        onClose();
      }
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal open onClose={() => { if (!saving) onClose(); }} title={order.parcel ? c.editTracking : c.addTracking}
      description={order.id + " · " + c.trackingHint} locale={locale}>
      <form onSubmit={(event) => void save(event)}>
        <div className="field"><label htmlFor="ops-tracking-number">{ow.tracking}</label>
          <input id="ops-tracking-number" autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false}
            required minLength={3} maxLength={100} value={trackingNumber} onChange={(event) => setTrackingNumber(event.target.value)} />
        </div>
        <div className="field"><label htmlFor="ops-carrier">{c.carrier}</label>
          <input id="ops-carrier" required minLength={2} maxLength={80} value={carrier} onChange={(event) => setCarrier(event.target.value)} />
        </div>
        <div className="field"><label htmlFor="ops-warehouse-code">{c.warehouse}</label>
          <input id="ops-warehouse-code" maxLength={80} value={warehouseCode} onChange={(event) => setWarehouseCode(event.target.value)} />
        </div>
        <button className="btn primary full" disabled={saving || carrier.trim().length < 2 || trackingNumber.trim().length < 3}>
          {saving ? ow.saving : c.saveTracking}<Check size={16} aria-hidden="true" />
        </button>
      </form>
    </Modal>
  );
}

function OperatorOrderTools({
  order,
  notifications,
  run,
  locale,
  telegram = false,
}: {
  order: Order;
  notifications: Notification[];
  run: (action: Action) => Promise<boolean>;
  locale: Locale;
  /** The customer turned Telegram order notices on: free texts below go there too, as typed. */
  telegram?: boolean;
}) {
  const [team, setTeam] = useState<"Закупки" | "Склад" | "Поддержка" | "Финансы">(order.assignment?.team ?? "Закупки");
  // Soum sums in the screen language ("сум" / "so‘m" / "UZS"), as on the customer pages.
  const money = (amount: number) => formatSum(amount, locale);
  const [priority, setPriority] = useState<"Обычный" | "Высокий" | "Срочный">(order.assignment?.priority ?? "Обычный");
  const [condition, setCondition] = useState<"ok" | "damaged" | "mismatch">(order.warehouseInspection?.condition ?? "ok");
  const [received, setReceived] = useState(String(order.warehouseInspection?.quantityReceived ?? order.quantity));
  const [warehouseNotes, setWarehouseNotes] = useState(order.warehouseInspection?.notes ?? "");
  const [packageGroup, setPackageGroup] = useState(order.warehouseInspection?.packageGroup ?? "");
  const [services, setServices] = useState<Array<"photo" | "repack" | "consolidate" | "split" | "fragile">>(order.warehouseInspection?.services ?? []);
  const [changeKind, setChangeKind] = useState<"price" | "variant" | "substitution" | "source-shipping" | "warehouse-service" | "customs">("variant");
  const [changeTitle, setChangeTitle] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [serviceQuoteAmounts, setServiceQuoteAmounts] = useState<Record<string, string>>({});
  const [serviceQuoteReasons, setServiceQuoteReasons] = useState<Record<string, string>>({});
  const [serviceDeclineReasons, setServiceDeclineReasons] = useState<Record<string, string>>({});
  const [previousValue, setPreviousValue] = useState("");
  const [proposedValue, setProposedValue] = useState("");
  const [amountDelta, setAmountDelta] = useState("0");
  const [resolvesWarehouseIssue, setResolvesWarehouseIssue] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async (action: Action, message: string) => {
    if (busy) return false;
    setBusy(true);
    try {
      const ok = await run(action);
      if (ok) toast.success(message);
      return ok;
    } finally {
      setBusy(false);
    }
  };
  if (order.cancelled) return <details className="ops-tools order-refund-tools">
    <summary><MessageSquareText size={18} /> Комментарий и разбор возврата</summary>
    <OrderIssueCasePanel order={order} notifications={notifications} run={run} locale={locale} />
  </details>;
  return (
    <details className="ops-tools">
      <summary><UserCheck size={18} /> {operatorOrderCopy[locale].tools}</summary>
      <OrderIssueCasePanel order={order} notifications={notifications} run={run} locale={locale} />
      {(order.warehouseServiceRequests ?? []).some((request) => ["requested", "approved"].includes(request.status)) && <section className="warehouse-service-ops">
        <h3>Услуги склада</h3>
        <p className="micro">Тарифы и пожелания — настройки Atlas. Перед подтверждением оператор проверяет возможности склада, точную стоимость и условия выполнения; эта запись не означает списание или выполненную операцию.</p>
        {pendingChange(order) && <p className="notice warning">{locale === "ru" ? "Сейчас ждём решения покупателя. Новую цену или услугу можно предложить после его ответа." : isUzbek(locale) ? uzText(locale, "Hozir xaridor javobi kutilmoqda. Javobdan keyin yangi narx yoki xizmat taklif qilishingiz mumkin.") : "Waiting for the customer’s decision. Offer another price or service after they respond."}</p>}
        {(order.warehouseServiceRequests ?? []).filter((request) => ["requested", "approved"].includes(request.status)).map((request) => {
          const expectedAmount = (request.feeUzs ?? 0) * request.units;
          const amountValue = serviceQuoteAmounts[request.id] ?? String(expectedAmount);
          const reasonValue = serviceQuoteReasons[request.id] ?? "Проверена возможность услуги и согласована её стоимость.";
          const declineReason = serviceDeclineReasons[request.id] ?? "Эта услуга недоступна на нашем складе.";
          return <article className="warehouse-service-admin-row" key={request.id}>
            <div><b>{serviceTitle(request, locale)}</b>{isParcelServiceRequest(request) && <p className="micro warehouse-service-parcel">{orderGroupCopy[locale].parcelCovers(request.parcelOrderIds!.join(", "))}</p>}<p>{serviceDescription(request, locale)}</p><p>{request.units} × {request.unit === "item" ? "шт." : request.unit === "photo" ? "фото" : request.unit === "day" ? "дн." : request.unit === "half-hour" ? "30 мин." : "посылка"}</p>{request.customerNote && <p className="warehouse-customer-note"><b>Пожелание клиента</b><span>{request.customerNote}</span></p>}{request.pricingMode === "fixed" && <p className="micro">Тариф из настроек: {money(request.feeUzs ?? 0)} за единицу · предложение за {request.units} ед.: {money(expectedAmount)}.</p>}</div>
            {request.status === "requested" && order.status === 2 && order.warehouseInspection ? <form className="warehouse-service-quote" onSubmit={(event) => {
              event.preventDefault();
              const amount = Math.round(Number(amountValue));
              void save({ type: "change-request-create", id: order.id, kind: "warehouse-service", title: request.title.ru, reason: reasonValue, warehouseServiceRequestId: request.id, amountDelta: amount }, "Стоимость услуги отправлена покупателю");
            }}>
              <div className="field"><label htmlFor={`warehouse-service-amount-${request.id}`}>Стоимость, сум{request.pricingMode === "fixed" ? " · тариф из настроек" : ""}</label><input id={`warehouse-service-amount-${request.id}`} type="number" min="0" max="100000000" step="1" required value={amountValue} disabled={request.pricingMode === "fixed"} onChange={(event) => setServiceQuoteAmounts((current) => ({ ...current, [request.id]: event.target.value }))} /></div>
              <div className="field"><label htmlFor={`warehouse-service-reason-${request.id}`}>Комментарий покупателю</label><input id={`warehouse-service-reason-${request.id}`} minLength={2} maxLength={500} required value={reasonValue} onChange={(event) => setServiceQuoteReasons((current) => ({ ...current, [request.id]: event.target.value }))} /></div>
              <button className="btn secondary" disabled={busy || pendingChange(order)}>Отправить стоимость на согласование</button>
              <div className="field warehouse-service-decline-reason"><label htmlFor={`warehouse-service-decline-${request.id}`}>Причина отказа</label><input id={`warehouse-service-decline-${request.id}`} minLength={2} maxLength={500} required value={declineReason} onChange={(event) => setServiceDeclineReasons((current) => ({ ...current, [request.id]: event.target.value }))} /></div>
              <button type="button" className="text-button warehouse-service-decline" disabled={busy || pendingChange(order)} onClick={() => void save({ type: "warehouse-service-decline", id: order.id, requestId: request.id, reason: declineReason }, "Запрос отмечен недоступным")}>Отметить услугу недоступной</button>
              <OperatorTelegramHint on={telegram} locale={locale} />
            </form> : request.status === "requested" ? <p className="micro">Согласование станет доступно после приёмки товара на склад.</p> : <div className="warehouse-service-completion"><strong>{money(request.quotedAmount ?? expectedAmount)}</strong>{request.prepaid && <small className="micro">Оплачено с заказом</small>}<button className="btn secondary" disabled={busy || order.status !== 2 || !order.warehouseInspection} onClick={() => void save({ type: "warehouse-service-complete", id: order.id, requestId: request.id }, "Статус услуги обновлён")}>Отметить выполненной</button>
              {/* A service paid with the order that the warehouse cannot do: declined, its amount goes back to the balance (29.11.2026). */}
              {request.prepaid && order.status === 2 && order.warehouseInspection && <>
                <div className="field warehouse-service-decline-reason"><label htmlFor={`warehouse-service-decline-${request.id}`}>Причина отказа</label><input id={`warehouse-service-decline-${request.id}`} minLength={2} maxLength={500} required value={declineReason} onChange={(event) => setServiceDeclineReasons((current) => ({ ...current, [request.id]: event.target.value }))} /></div>
                <button type="button" className="text-button warehouse-service-decline" disabled={busy || pendingChange(order)} onClick={() => void save({ type: "warehouse-service-decline", id: order.id, requestId: request.id, reason: declineReason }, "Услуга отклонена, оплата возвращена на баланс")}>Не можем выполнить — вернуть {money(request.quotedAmount ?? 0)} на баланс</button>
              </>}</div>}
          </article>;
        })}
      </section>}
      <div className="ops-tools-grid">
        <form onSubmit={(event) => { event.preventDefault(); void save({ type: "assign-order", id: order.id, team, priority }, "Ответственный и приоритет сохранены"); }}>
          <h3>Ответственный</h3>
          <div className="two-fields">
            <div className="field"><label htmlFor={`team-${order.id}`}>Команда</label><select id={`team-${order.id}`} value={team} onChange={(event) => setTeam(event.target.value as typeof team)}>{["Закупки", "Склад", "Поддержка", "Финансы"].map((value) => <option key={value}>{value}</option>)}</select></div>
            <div className="field"><label htmlFor={`priority-${order.id}`}>Приоритет</label><select id={`priority-${order.id}`} value={priority} onChange={(event) => setPriority(event.target.value as typeof priority)}>{["Обычный", "Высокий", "Срочный"].map((value) => <option key={value}>{value}</option>)}</select></div>
          </div>
          <button className="btn secondary" disabled={busy}>Сохранить назначение</button>
        </form>
        <form onSubmit={(event) => { event.preventDefault(); void save({ type: "warehouse-inspect", id: order.id, condition, quantityReceived: Number(received), notes: warehouseNotes, services, packageGroup }, "Приёмка на складе сохранена"); }}>
          <h3>Приёмка на складе</h3>
          <div className="two-fields"><div className="field"><label htmlFor={`condition-${order.id}`}>Состояние</label><select id={`condition-${order.id}`} value={condition} onChange={(event)=>setCondition(event.target.value as typeof condition)}><option value="ok">В порядке</option><option value="damaged">Повреждение</option><option value="mismatch">Не совпадает с заказом</option></select></div><div className="field"><label htmlFor={`received-${order.id}`}>Получено, шт.</label><input id={`received-${order.id}`} type="number" min="0" max="100" required value={received} onChange={(event)=>setReceived(event.target.value)}/></div></div>
          <div className="field"><label htmlFor={`group-${order.id}`}>Группа посылки</label><input id={`group-${order.id}`} maxLength={80} placeholder="Например, BOX-24" value={packageGroup} onChange={(event)=>setPackageGroup(event.target.value)}/></div>
          <fieldset className="service-options"><legend>{locale === "ru" ? "Отметки приёмки" : isUzbek(locale) ? uzText(locale, "Qabul belgilari") : "Intake tags"}</legend><p className="micro">{locale === "ru" ? "Внутренняя фиксация при осмотре — это не выбранная клиентом услуга и не основание для оплаты." : isUzbek(locale) ? uzText(locale, "Ko‘rik paytidagi ichki qayd — mijoz tanlagan xizmat ham, to‘lov uchun asos ham emas.") : "Internal inspection notes only — not a customer-requested service or a charge."}</p>{[["photo","Фото"],["repack","Переупаковка"],["consolidate","Объединение"],["split","Разделение"],["fragile","Хрупкий груз"]].map(([value,label])=><label key={value}><input type="checkbox" checked={services.includes(value as typeof services[number])} onChange={(event)=>setServices(event.target.checked?[...new Set([...services,value as typeof services[number]])]:services.filter(item=>item!==value))}/>{label}</label>)}</fieldset>
          <div className="field"><label htmlFor={`warehouse-note-${order.id}`}>Комментарий приёмки</label><textarea id={`warehouse-note-${order.id}`} rows={3} maxLength={500} value={warehouseNotes} onChange={(event)=>setWarehouseNotes(event.target.value)}/></div>
          <button className="btn secondary" disabled={busy || order.status !== 2}>Сохранить приёмку</button>
          {order.status !== 2 && <p className="micro">Доступно, когда заказ прибыл на зарубежный склад.</p>}
        </form>
        <form onSubmit={(event) => { event.preventDefault(); void save({ type: "change-request-create", id: order.id, kind: changeKind, title: changeTitle, reason: changeReason, previousValue: previousValue || undefined, proposedValue: proposedValue || undefined, resolvesWarehouseIssue: resolvesWarehouseIssue || undefined, amountDelta: Math.round(Number(amountDelta)) }, "Запрос отправлен покупателю").then((ok)=>{if(ok){setChangeTitle("");setChangeReason("");setPreviousValue("");setProposedValue("");setAmountDelta("0");setResolvesWarehouseIssue(false)}}); }}>
          <h3>Согласовать изменение</h3>
          <div className="field"><label htmlFor={`change-kind-${order.id}`}>Тип</label><select id={`change-kind-${order.id}`} value={changeKind} onChange={(event)=>{setChangeKind(event.target.value as typeof changeKind);if(event.target.value!=="substitution")setResolvesWarehouseIssue(false)}}><option value="price">Цена</option><option value="variant">Вариант</option><option value="substitution">Замена товара</option><option value="source-shipping">Доставка магазина</option><option value="warehouse-service">Услуга склада</option><option value="customs">Таможенные данные</option></select></div>
          <div className="field"><label htmlFor={`change-title-${order.id}`}>Что изменилось</label><input id={`change-title-${order.id}`} required minLength={2} maxLength={120} value={changeTitle} onChange={(event)=>setChangeTitle(event.target.value)}/></div>
          <div className="two-fields"><div className="field"><label htmlFor={`previous-${order.id}`}>Было</label><input id={`previous-${order.id}`} maxLength={240} value={previousValue} onChange={(event)=>setPreviousValue(event.target.value)}/></div><div className="field"><label htmlFor={`proposed-${order.id}`}>Стало</label><input id={`proposed-${order.id}`} maxLength={240} value={proposedValue} onChange={(event)=>setProposedValue(event.target.value)}/></div></div>
          {order.warehouseInspection && order.warehouseInspection.condition !== "ok" && <label className="warehouse-issue-resolution"><input type="checkbox" checked={resolvesWarehouseIssue} disabled={changeKind !== "substitution"} onChange={(event)=>setResolvesWarehouseIssue(event.target.checked)}/><span>{locale === "ru" ? "Это замена решает проблему, зафиксированную складом" : isUzbek(locale) ? uzText(locale, "Bu almashtirish ombor qayd etgan muammoni hal qiladi") : "This substitution resolves the issue flagged by the warehouse"}<small>{locale === "ru" ? "Взвешивание разблокируется только после явного согласия покупателя и заполнения поля «Стало»." : isUzbek(locale) ? uzText(locale, "Tortish faqat xaridor aniq rozilik bildirgach va «Yangi qiymat» maydoni to‘ldirilgach ochiladi.") : "Weighing unlocks only after the customer explicitly approves and a replacement is specified."}</small></span></label>}
          <div className="field"><label htmlFor={`change-amount-${order.id}`}>Изменение суммы, сум</label><input id={`change-amount-${order.id}`} type="number" min="-100000000" max="100000000" step="1" value={amountDelta} onChange={(event)=>setAmountDelta(event.target.value)}/></div>
          {["price","variant","substitution"].includes(changeKind) && orderInsuranceRate(order) && Number(amountDelta) ? <p className="micro">Посылка под гарантией сохранности: покупатель увидит {Number(amountDelta) > 0 ? "+" : "−"}{money(Math.abs(Math.round(Number(amountDelta) * (1 + orderInsuranceRate(order)!))))} — с платой за гарантию {Math.round(orderInsuranceRate(order)! * 1000) / 10} % от разницы цены.</p> : null}
          <div className="field"><label htmlFor={`change-reason-${order.id}`}>Причина</label><textarea id={`change-reason-${order.id}`} required minLength={2} maxLength={500} rows={3} value={changeReason} onChange={(event)=>setChangeReason(event.target.value)}/></div>
          <OperatorTelegramHint on={telegram} locale={locale} />
          <button className="btn secondary" disabled={busy || !changeTitle.trim() || !changeReason.trim() || pendingChange(order)}>Отправить на согласование</button>
          {pendingChange(order) && <p className="micro">Покупатель ещё не ответил на предыдущий запрос.</p>}
        </form>
      </div>
    </details>
  );
}

function OperatorOrderCommunication({
  order,
  customerName,
  customerEmail,
  recipientAvailable,
  run,
  locale,
  telegram = false,
}: {
  order: Order;
  customerName: string;
  customerEmail: string;
  recipientAvailable: boolean;
  run: (action: Action) => Promise<boolean>;
  locale: Locale;
  /** The customer turned Telegram order notices on: the notice below goes there too, as typed. */
  telegram?: boolean;
}) {
  const [note, setNote] = useState("");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const words = pickLocale({
    ru: {
      panel: "Заметки и сообщение покупателю",
      internalTitle: "Внутренняя заметка",
      internalHint: "Видна только оператору Atlas",
      addNote: "Добавить заметку",
      notes: "Последние заметки",
      customerTitle: "Уведомление покупателю",
      recipient: "Получатель по этому заказу",
      titleLabel: "Заголовок уведомления",
      messageLabel: "Текст уведомления",
      send: "Отправить уведомление в Atlas",
      channelHint: "Сообщение появится в уведомлениях выбранного аккаунта Atlas.",
      noRecipient: "Не удалось определить аккаунт этого заказа. Обновите очередь перед отправкой.",
      noteSaved: "Внутренняя заметка сохранена",
      notificationSaved: "Уведомление сохранено в Atlas",
      saving: "Сохраняем…",
      titlePlaceholder: "Например, Уточните размер",
      messagePlaceholder: "Напишите, что нужно сообщить покупателю",
    },
    uz: {
      panel: "Izohlar va xaridorga xabar",
      internalTitle: "Ichki izoh",
      internalHint: "Faqat Atlas operatoriga ko‘rinadi",
      addNote: "Izoh qo‘shish",
      notes: "So‘nggi izohlar",
      customerTitle: "Xaridorga bildirishnoma",
      recipient: "Ushbu buyurtma bo‘yicha oluvchi",
      titleLabel: "Bildirishnoma sarlavhasi",
      messageLabel: "Bildirishnoma matni",
      send: "Atlasda bildirishnoma yuborish",
      channelHint: "Xabar tanlangan Atlas akkauntining bildirishnomalarida ko‘rinadi.",
      noRecipient: "Bu buyurtma akkauntini aniqlab bo‘lmadi. Yuborishdan oldin navbatni yangilang.",
      noteSaved: "Ichki izoh saqlandi",
      notificationSaved: "Bildirishnoma Atlasda saqlandi",
      saving: "Saqlanmoqda…",
      titlePlaceholder: "Masalan, O‘lchamni aniqlashtiring",
      messagePlaceholder: "Xaridorga aytilishi kerak bo‘lgan ma’lumotni yozing",
    },
    en: {
      panel: "Notes and customer message",
      internalTitle: "Internal note",
      internalHint: "Visible to Atlas operators only",
      addNote: "Add note",
      notes: "Recent notes",
      customerTitle: "Customer notification",
      recipient: "Recipient for this order",
      titleLabel: "Notification title",
      messageLabel: "Notification message",
      send: "Save in-app notification",
      channelHint: "The message appears in this Atlas account’s notifications.",
      noRecipient: "Could not identify this order’s account. Refresh the queue before sending.",
      noteSaved: "Internal note saved",
      notificationSaved: "Notification saved in Atlas",
      saving: "Saving…",
      titlePlaceholder: "For example, Please confirm the size",
      messagePlaceholder: "Write what the customer needs to know",
    },
  }, locale);
  const saveNote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !note.trim()) return;
    setBusy(true);
    try {
      if (await run({ type: "staff-note", id: order.id, text: note.trim() })) {
        setNote("");
        toast.success(words.noteSaved);
      }
    } finally {
      setBusy(false);
    }
  };
  const sendNotification = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !recipientAvailable || !title.trim() || !message.trim()) return;
    setBusy(true);
    try {
      // Account selection is intentionally absent: runOrderAction resolves the
      // owner from this order ID before posting the action to the operator API.
      const action: Action = {
        type: "customer-notification",
        id: order.id,
        title: title.trim(),
        message: message.trim(),
      };
      if (await run(action)) {
        setTitle("");
        setMessage("");
        toast.success(words.notificationSaved);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="ops-tools operator-order-communication">
      <summary><MessageSquareText size={18} /> {words.panel}</summary>
      <div className="ops-tools-grid">
        <form onSubmit={(event) => void saveNote(event)}>
          <h3>{words.internalTitle}</h3>
          <div className="field">
            <label htmlFor={`internal-note-${order.id}`}>{words.internalHint}</label>
            <textarea id={`internal-note-${order.id}`} required minLength={1} maxLength={500} rows={3} value={note} disabled={busy} onChange={(event) => setNote(event.target.value)} />
          </div>
          <button className="btn secondary" disabled={busy || !recipientAvailable || !note.trim()}>{busy ? words.saving : words.addNote}</button>
          {!!order.staffNotes?.length && <section className="staff-notes">
            <h3>{words.notes}</h3>
            {[...order.staffNotes].reverse().slice(0, 3).map((item) => (
              <p key={item.id}><time>{new Date(item.at).toLocaleString(localeTag(locale))}</time>{item.text}</p>
            ))}
          </section>}
        </form>
        <form onSubmit={(event) => void sendNotification(event)}>
          <h3>{words.customerTitle}</h3>
          <p className="micro"><b>{words.recipient}:</b> {recipientAvailable ? customerName : words.noRecipient}{recipientAvailable && customerEmail ? <small> · {customerEmail}</small> : null}</p>
          <div className="field">
            <label htmlFor={`notification-title-${order.id}`}>{words.titleLabel}</label>
            <input id={`notification-title-${order.id}`} required minLength={2} maxLength={120} value={title} disabled={busy || !recipientAvailable} placeholder={words.titlePlaceholder} onChange={(event) => setTitle(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor={`notification-message-${order.id}`}>{words.messageLabel}</label>
            <textarea id={`notification-message-${order.id}`} required minLength={1} maxLength={300} rows={3} value={message} disabled={busy || !recipientAvailable} placeholder={words.messagePlaceholder} onChange={(event) => setMessage(event.target.value)} />
          </div>
          <p className="micro">{words.channelHint}</p>
          <OperatorTelegramHint on={telegram} locale={locale} />
          <button className="btn secondary" disabled={busy || !recipientAvailable || !title.trim() || !message.trim()}>{busy ? words.saving : words.send}</button>
        </form>
      </div>
    </details>
  );
}

function CustomerWarehouseServices({
  order,
  parcel = [],
  pricing,
  locale,
  busy,
  run,
  label,
}: {
  order: Order;
  /** Parcel-wide requests covering this order (kept on it or on another order of the parcel); ticked in the parcel's services. */
  parcel?: ParcelServiceRequest[];
  /** The variant, when one panel holds several lines of a store parcel. */
  label?: string;
  pricing: Pricing;
  locale: Locale;
  busy: boolean;
  run: (action: Action) => Promise<boolean>;
}) {
  // Soum sums in the screen language ("сум" / "so‘m" / "UZS"), as on the customer pages.
  const money = (amount: number) => formatSum(amount, locale);
  const [serviceId, setServiceId] = useState("");
  const [units, setUnits] = useState("1");
  const [customerNote, setCustomerNote] = useState("");
  const [sending, setSending] = useState(false);
  const words = pickLocale({
    ru: { title: "Услуги склада", intro: "Выберите нужное после приёмки и до взвешивания. Тариф показан заранее, но сначала оператор подтвердит возможность, затем вы отдельно согласуете точную сумму. Без согласия услугу не выполнят.", empty: "Дополнительных услуг не запрошено", add: "Услуга", quote: "Цена будет предложена оператором", fixed: "Тариф по настройкам", package: "посылка", item: "шт.", day: "дней", photo: "фото", halfHour: "интервалов по 30 мин.", requested: "Проверяется складом", quoted: "Ожидает вашего решения", approved: "Вы одобрили · ожидает выполнения", declined: "Вы отклонили", completed: "Отмечено оператором", checkout: "Отмечено в корзине", amount: "Количество", request: "Отправить запрос", note: "Опишите, что нужно сделать", noteHint: "До 500 символов", fixedPending: "Тариф зафиксирован; сумма будет добавлена только после подтверждения услуги и вашего согласия.", send: "Запрос передан оператору" },
    uz: { title: "Ombor xizmatlari", intro: "Kerakli xizmatni qabuldan keyin va tortishdan oldin tanlang. Tarif oldindan ko‘rsatiladi, lekin avval operator imkoniyatni, so‘ng siz aniq summani tasdiqlaysiz. Roziligingizsiz xizmat bajarilmaydi.", empty: "Qo‘shimcha xizmat so‘ralmagan", add: "Xizmat", quote: "Narxni operator taklif qiladi", fixed: "Sozlamalardagi tarif", package: "posilka", item: "dona", day: "kun", photo: "foto", halfHour: "30 daqiqalik interval", requested: "Ombor tekshirmoqda", quoted: "Qaroringiz kutilmoqda", approved: "Tasdiqlandi · bajarilishi kutilmoqda", declined: "Rad etildi", completed: "Operator bajardi deb belgiladi", checkout: "Savatda belgilangan", amount: "Miqdor", request: "So‘rov yuborish", note: "Nima qilish kerakligini yozing", noteHint: "500 belgigacha", fixedPending: "Tarif qayd etilgan; xizmat imkoniyati tasdiqlanib, rozilik berganingizdan keyingina summa qo‘shiladi.", send: "So‘rov operatorga yuborildi" },
    en: { title: "Warehouse services", intro: "Choose a service after intake and before weighing. The rate is shown up front; the operator first checks feasibility, then you approve the exact amount. Nothing is done without approval.", empty: "No optional service requested", add: "Service", quote: "Operator will provide a quote", fixed: "Configured rate", package: "package", item: "items", day: "days", photo: "photos", halfHour: "30-minute units", requested: "Warehouse is checking", quoted: "Awaiting your decision", approved: "Approved by you · awaiting fulfilment", declined: "Declined by you", completed: "Marked by operator", checkout: "Selected in cart", amount: "Quantity", request: "Send request", note: "Describe what you need", noteHint: "Up to 500 characters", fixedPending: "The rate is set; the amount is added only after the service is confirmed and you approve it.", send: "Request sent to operator" },
  }, locale);
  // Parcel-wide requests and the ones ticked in the cart are in the parcel's services list (ParcelServices); here only
  // what was asked at the warehouse for this order, and no second ask for anything already asked.
  const requests = (order.warehouseServiceRequests ?? []).filter((request) => !isParcelServiceRequest(request) && request.origin !== "checkout");
  const activeIds = new Set([...(order.warehouseServiceRequests ?? []), ...parcel.map((item) => item.request)].filter((request) => ["requested", "quoted", "approved"].includes(request.status)).map((request) => request.serviceId));
  const available = order.status === 2 && order.warehouseInspection
    ? pricing.serviceCatalog.filter((service) => service.enabled && service.requestStage === "warehouse" && !activeIds.has(service.id))
    : [];
  const selected = available.find((service) => service.id === serviceId) ?? available[0];
  if (!requests.length && !available.length) return null;
  const unitLabel = (unit: WarehouseServiceRequest["unit"]) => unit === "package" ? words.package : unit === "item" ? words.item : unit === "day" ? words.day : unit === "photo" ? words.photo : words.halfHour;
  const statusLabel = (status: WarehouseServiceRequest["status"]) => status === "requested" ? words.requested : status === "quoted" ? words.quoted : status === "approved" ? words.approved : status === "declined" ? words.declined : words.completed;
  const requestedUnits = selected?.unit === "package" ? 1 : selected?.unit === "item" ? order.quantity : Math.max(1, Math.min(100, Number(units) || 1));
  const configuredAmount = selected?.pricingMode === "fixed" ? serviceFeeForCountry(selected, order.product.country, pricing.fx) * requestedUnits : undefined;
  return <details className="customer-warehouse-services">
    <summary>{words.title}{label ? ` · ${label}` : ""}<span>{requests.length || available.length}</span></summary>
    <div className="customer-warehouse-services-body">
      <p className="micro">{words.intro}</p>
      {requests.length > 0 && <div className="warehouse-service-request-list">{requests.map((request) => <article className={`warehouse-service-request ${request.status}`} key={request.id}>
        <div><strong>{serviceTitle(request, locale)}</strong><small>{request.origin === "checkout" ? words.checkout : `${request.units} × ${unitLabel(request.unit)}`}</small>{request.customerNote && <small>{request.customerNote}</small>}</div>
        <div><b>{statusLabel(request.status)}</b>{request.quotedAmount !== undefined && <small>{money(request.quotedAmount)}</small>}</div>
      </article>)}</div>}
      {available.length > 0 && selected && <div className="warehouse-service-request-form">
        <div className="field"><label htmlFor={`warehouse-service-select-${order.id}`}>{words.add}</label><select id={`warehouse-service-select-${order.id}`} value={selected.id} onChange={(event) => {setServiceId(event.target.value);setUnits("1");setCustomerNote("")}}>{available.map((service) => <option value={service.id} key={service.id}>{serviceTitle(service, locale)}</option>)}</select></div>
        <p className="micro">{serviceDescription(selected, locale)}</p>
        {!["package", "item"].includes(selected.unit) && <div className="field"><label htmlFor={`warehouse-service-units-${order.id}`}>{words.amount} · {unitLabel(selected.unit)}</label><input id={`warehouse-service-units-${order.id}`} type="number" min="1" max="100" step="1" value={units} onChange={(event) => setUnits(event.target.value)} /></div>}
        {selected.id === "special-request" && <div className="field"><label htmlFor={`warehouse-service-note-${order.id}`}>{words.note}</label><textarea id={`warehouse-service-note-${order.id}`} rows={3} maxLength={500} required value={customerNote} placeholder={words.noteHint} onChange={(event) => setCustomerNote(event.target.value)} /></div>}
        <p className="micro">{configuredAmount !== undefined ? `${words.fixed}: ${money(serviceFeeForCountry(selected, order.product.country, pricing.fx))} × ${requestedUnits} = ${money(configuredAmount)}. ${words.fixedPending}` : words.quote}</p>
        <button className="btn secondary" disabled={busy || sending || (selected.id === "special-request" && !customerNote.trim())} onClick={async () => { setSending(true); try { const ok = await run({ type: "warehouse-service-request", id: order.id, serviceId: selected.id, units: requestedUnits, customerNote: customerNote.trim() || undefined }); if (ok) { setCustomerNote(""); setUnits("1"); toast.success(words.send); } } finally { setSending(false); } }} aria-busy={sending || undefined}>{sending ? <><Loader2 size={16} className="spin" aria-hidden="true" />{locale === "ru" ? "Отправляем запрос…" : isUzbek(locale) ? uzText(locale, "So‘rov yuborilmoqda…") : "Sending the request…"}</> : words.request}</button>
        {sending && <p className="micro" role="status">{locale === "ru" ? "Это запрос: оператор сначала проверит возможность и цену, услуга не считается выполненной." : isUzbek(locale) ? uzText(locale, "Bu so‘rov: operator avval imkoniyat va narxni tekshiradi, xizmat bajarilgan hisoblanmaydi.") : "This is a request: an operator checks feasibility and price first; the service is not done yet."}</p>}
      </div>}
      {!requests.length && !available.length && <p className="micro">{words.empty}</p>}
    </div>
  </details>;
}

type OrderDocument={id:string;order_id:string;kind:string;filename:string;content_type:string;size:number;created_at:number};
// `orderIds`: the documents of every line of one store parcel in one list (customers); uploads go to `orderId`.
function OrderDocuments({orderId,orderIds,accountId,operatorMode,locale}:{orderId:string;orderIds?:readonly string[];accountId?:string;operatorMode:boolean;locale:Locale}){
 const idsKey=(orderIds??[orderId]).join('\n');
 const [documents,setDocuments]=useState<OrderDocument[]>([]),[busy,setBusy]=useState(false);
 const words=pickLocale({ru:{title:'Документы заказа',empty:'Документов пока нет',invoice:'Счёт',proof:'Подтверждение покупки',photo:'Фото со склада',report:'Акт склада',upload:'Добавить документ',open:'Скачать'},uz:{title:'Buyurtma hujjatlari',empty:'Hujjatlar hali yo‘q',invoice:'Hisob',proof:'Xarid tasdig‘i',photo:'Ombor fotosi',report:'Ombor dalolatnomasi',upload:'Hujjat qo‘shish',open:'Yuklab olish'},en:{title:'Order documents',empty:'No documents yet',invoice:'Invoice',proof:'Purchase proof',photo:'Warehouse photo',report:'Warehouse report',upload:'Add document',open:'Download'}}, locale);
 const load=useCallback(async()=>{const response=await fetch(`/api/order-documents${operatorMode&&accountId?`?accountId=${encodeURIComponent(accountId)}`:''}`,{cache:'no-store'});const data=await response.json() as {documents?:OrderDocument[]};if(response.ok){const ids=idsKey.split('\n');setDocuments((data.documents??[]).filter(item=>ids.includes(item.order_id)))}},[accountId,operatorMode,idsKey]);
 useEffect(()=>{queueMicrotask(()=>void load())},[load]);
 async function upload(form:HTMLFormElement){const body=new FormData(form);body.set('orderId',orderId);body.set('customerId',accountId??'');setBusy(true);try{const response=await fetch('/api/order-documents',{method:'POST',body});const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error??'Upload failed');form.reset();await load();toast.success(words.upload)}catch(error){toast.error((error as Error).message)}finally{setBusy(false)}}
 const labels:Record<string,string>={invoice:words.invoice,'purchase-proof':words.proof,'warehouse-photo':words.photo,'warehouse-report':words.report};
 return <details className="order-documents"><summary>{words.title}<span>{documents.length}</span></summary><div className="document-list">{documents.length?documents.map(item=><a key={item.id} href={`/api/order-documents?id=${encodeURIComponent(item.id)}`}><span><b>{labels[item.kind]??item.kind}</b><small>{item.filename}</small></span><strong>{words.open}</strong></a>):<p className="micro">{words.empty}</p>}</div>{operatorMode&&accountId&&<form className="document-upload" onSubmit={event=>{event.preventDefault();void upload(event.currentTarget)}}><select name="kind" aria-label="Тип документа"><option value="invoice">{words.invoice}</option><option value="purchase-proof">{words.proof}</option><option value="warehouse-photo">{words.photo}</option><option value="warehouse-report">{words.report}</option></select><input name="file" type="file" accept="image/jpeg,image/png,application/pdf" required/><button className="btn secondary" disabled={busy}>{busy?'…':words.upload}</button></form>}</details>
}
type OrderConfirmation = { id: string; cancel: boolean; amount: number; manualRefund?: number; storeShipping?: boolean; customs?: boolean; payment?: boolean; /** The checkout the payment covers: one payment for all its waiting lines. */ batchId?: string; /** An operator's extra invoice to pay. */ extraCharge?: string;
  /** An answer to a change request that moves the order total: asked once more, like a payment (`amount` is the delta's size). */
  change?: { requestId: string; decision: "approved" | "declined"; delta: number; title: string } };
/** The confirmation dialog's wording for change requests, an unpaid cancellation and the empty search. */
const dialogCopy = /*@__PURE__*/withCyrillic({
  ru: { approveTitle: (title: string) => `Подтвердить: ${title}?`, declineTitle: (title: string) => `Отклонить: ${title}?`, up: (amount: string) => `Сумма заказа вырастет на ${amount}.`, down: (amount: string) => `Сумма заказа уменьшится на ${amount}.`, declined: "Изменение не будет принято, сумма заказа не изменится.", delta: "Изменение суммы", cancelUnpaid: "Заказ будет отменён. Он не оплачен, поэтому возвращать нечего.", resetSearch: "Сбросить поиск" },
  uz: { approveTitle: (title: string) => `Tasdiqlaysizmi: ${title}?`, declineTitle: (title: string) => `Rad etasizmi: ${title}?`, up: (amount: string) => `Buyurtma summasi ${amount} ga oshadi.`, down: (amount: string) => `Buyurtma summasi ${amount} ga kamayadi.`, declined: "O‘zgarish qabul qilinmaydi, buyurtma summasi o‘zgarmaydi.", delta: "Summa o‘zgarishi", cancelUnpaid: "Buyurtma bekor qilinadi. U to‘lanmagan, shuning uchun qaytariladigan narsa yo‘q.", resetSearch: "Qidiruvni tozalash" },
  en: { approveTitle: (title: string) => `Approve: ${title}?`, declineTitle: (title: string) => `Decline: ${title}?`, up: (amount: string) => `The order total goes up by ${amount}.`, down: (amount: string) => `The order total goes down by ${amount}.`, declined: "The change will not be made and the order total stays the same.", delta: "Change in total", cancelUnpaid: "The order will be cancelled. It is unpaid, so there is nothing to refund.", resetSearch: "Clear search" },
});
const cancellationCopy = withCyrillic({
  ru: { line: "Отменить позицию", manual: "Заказ будет отменён. Возврат оплаты обработает администратор.", refund: "На ручной возврат" },
  uz: { line: "Pozitsiyani bekor qilish", manual: "Buyurtma bekor qilinadi. To‘lovni administrator qaytaradi.", refund: "Qo‘lda qaytarishga" },
  en: { line: "Cancel item", manual: "The order will be cancelled. An administrator will handle the refund.", refund: "For manual refund" },
});
const markPickupCopy = withCyrillic({
  ru: "Отметить готовность к выдаче",
  uz: "Olib ketishga tayyorligini belgilash",
  en: "Mark ready for pickup",
});
const refundMarkerCopy = /*@__PURE__*/withCyrillic({ ru: "Отметка возврата в Atlas", uz: "Atlasdagi qaytarish belgisi", en: "Refund marker in Atlas" } as const);
const intakeTagCopy = {
  photo: /*@__PURE__*/withCyrillic({ ru: "Фото", uz: "Foto", en: "Photo requested at intake" }),
  repack: /*@__PURE__*/withCyrillic({ ru: "Переупаковка", uz: "Qayta qadoqlash", en: "Repacking noted" }),
  consolidate: /*@__PURE__*/withCyrillic({ ru: "Объединение", uz: "Birlashtirish", en: "Consolidation noted" }),
  split: /*@__PURE__*/withCyrillic({ ru: "Разделение", uz: "Bo‘lish", en: "Split shipment noted" }),
  fragile: /*@__PURE__*/withCyrillic({ ru: "Хрупкий груз", uz: "Mo‘rt yuk", en: "Fragile handling noted" }),
} as const;

/** Since 11 October 2026: one panel for a whole store parcel, its services ticked, and the customs strip of a checkout. */
const parcelCopy = /*@__PURE__*/withCyrillic({
  ru: { details: "Подробности посылки", services: "Услуги", customsAtlas: "Оплата таможни через Atlas", customsOn: "оплатим за вас", customsOff: "не выбрана — оплачиваете вы", lines: "Номера позиций", customsSelf: "Оплачивается отдельно, в сумму заказа не входит", customsOver: (usd: string) => `Сверх лимита ${usd}`, customsBadge: "Оплатит Atlas", customsAtlasSettle: "после выпуска сверим, остаток вернём на баланс", customsWithin: "в пределах лимита — пошлина не ожидается", estimate: "по расчёту", chosen: "выбрано", notChosen: "не выбрано" },
  uz: { details: "Posilka tafsilotlari", services: "Xizmatlar", customsAtlas: "Bojni Atlas orqali to‘lash", customsOn: "siz uchun to‘laymiz", customsOff: "tanlanmagan — o‘zingiz to‘laysiz", lines: "Pozitsiya raqamlari", customsSelf: "Alohida to‘lanadi, buyurtma summasiga kirmaydi", customsOver: (usd: string) => `Limitdan ortiq ${usd}`, customsBadge: "Atlas to‘laydi", customsAtlasSettle: "chiqarilgach solishtiramiz, qoldiq balansga qaytadi", customsWithin: "limit doirasida — boj kutilmaydi", estimate: "hisob bo‘yicha", chosen: "tanlangan", notChosen: "tanlanmagan" },
  en: { details: "Parcel details", services: "Services", customsAtlas: "Customs paid through Atlas", customsOn: "we pay it for you", customsOff: "not chosen — you pay it", lines: "Item numbers", customsSelf: "Paid separately, not part of the order total", customsOver: (usd: string) => `Above the allowance ${usd}`, customsBadge: "Atlas pays", customsAtlasSettle: "settled after release, the rest returns to your balance", customsWithin: "within the allowance — no duty expected", estimate: "estimated", chosen: "chosen", notChosen: "not chosen" },
});

/** A line's own stage and whether it waits for the customer: one rule for its row and for its parcel's panel. */
function lineState(o: Order, locale: Locale) {
  const ow = { ...customerOrderCopy[locale], ...customerOrderDisclosureCopy[locale] };
  const gc = orderGroupCopy[locale];
  const statuses = localizedParcelStages(locale);
  // The payment is the whole checkout's: it waits on the order card above, not on each line.
  const needsAction = !o.cancelled && (isExtra(o) || pendingChange(o) || (o.extraCharges ?? []).some(charge => charge.status === "pending"));
  const stage = o.cancelled ? ow.cancelled : o.payment?.status === "refunded" ? refundMarkerCopy[locale] : o.payment?.status === "pending" && !isPaymentDueOnReceipt(o) ? gc.awaitingPayment : o.status === 4 && o.pickupReadyAt !== undefined ? pickupReadyCopy[locale] : statuses[parcelStageOf(o)];
  const tone = o.cancelled || o.payment?.status === "refunded" ? "muted" : o.status === 5 ? "ok" : "info";
  return { needsAction, stage, tone };
}

/** The cells of a variant row: thumb, variant, quantity, its own stage when the card heading does not say it, the sum. */
function lineCells(o: Order, showThumb: boolean, headerStage: string | undefined, locale: Locale) {
  const gc = orderGroupCopy[locale];
  const { needsAction, stage, tone } = lineState(o, locale);
  return <>
    {showThumb && <span className="og-line-thumb" aria-hidden="true"><ProductImage product={o.product} decorative locale={locale} size={160} /></span>}
    <span className="og-line-variant">{readableVariant(o.variant, o.product.sourceOptions) || gc.noVariant}</span>
    <span className="og-line-qty">× {o.quantity}</span>
    <span className="og-line-flags">
      {stage !== headerStage && <span className={"order-x-status " + tone}>{stage}</span>}
      {needsAction && <span className="order-x-status warn">{gc.action(1)}</span>}
    </span>
    <strong className="og-line-sum"><Money value={orderCustomerTotal(o)} locale={locale} /></strong>
  </>;
}

/** A variant row of a store parcel with several lines: a plain row, the parcel's one panel below opens the details. */
function OrderLineRow({ order, showThumb, headerStage, panelId, locale }: { order: Order; showThumb: boolean; headerStage: string; panelId: string; locale: Locale }) {
  return <div className="og-line-row" id={order.id} data-parcel={panelId} data-cancelled={order.cancelled || undefined}>
    {lineCells(order, showThumb, headerStage, locale)}
    <span className="og-line-chevron" aria-hidden="true" />
  </div>;
}

/** What was chosen for the parcel, ticked: services from the cart ("в сумме заказа") and whether Atlas pays customs. */
function ParcelServices({ lines, siblings, locale }: { lines: readonly Order[]; siblings: readonly Order[]; locale: Locale }) {
  const gc = orderGroupCopy[locale];
  const pc = parcelCopy[locale];
  const requests = [...new Map([
    ...lines.flatMap((o) => parcelServicesFor(siblings, o.id).map((item) => item.request)),
    ...lines.flatMap((o) => (o.warehouseServiceRequests ?? []).filter((request) => !isParcelServiceRequest(request) && request.origin === "checkout")),
  ].map((request) => [request.id, request] as const)).values()];
  const customs = lines.find((o) => !o.cancelled && o.customs)?.customs;
  const showCustoms = Boolean(customs && (customs.helpRequested || customs.dutiableUsd > 0));
  if (!requests.length && !showCustoms) return null;
  const tick = (on: boolean) => <span className="og-tick" aria-hidden="true">{on && <Check size={12} strokeWidth={3} />}</span>;
  return <div className="og-services-fact"><dt>{pc.services}</dt><dd><ul className="og-services">
    {requests.map((request) => {
      const on = request.status !== "declined";
      return <li key={request.id} data-on={on || undefined}>
        {tick(on)}
        <span>{serviceTitle(request, locale)}<span className="sr-only"> — {on ? pc.chosen : pc.notChosen}</span></span>
        <small>{request.pricingMode === "value-percent" ? gc.serviceIncluded : request.prepaid && request.status === "approved" ? gc.servicePrepaid : request.prepaid && request.status === "declined" ? gc.serviceRefunded : gc.serviceStatus[request.status]}{request.quotedAmount !== undefined && <> · <Money value={request.quotedAmount} locale={locale} /></>}</small>
      </li>;
    })}
    {showCustoms && customs && <li data-on={customs.helpRequested || undefined}>
      {tick(Boolean(customs.helpRequested))}
      <span>{pc.customsAtlas}<span className="sr-only"> — {customs.helpRequested ? pc.chosen : pc.notChosen}</span></span>
      <small>{customs.helpRequested ? pc.customsOn : pc.customsOff}</small>
    </li>}
  </ul></dd></div>;
}

/** What one line waits for from the customer: an operator's invoice, a change request, a доплата. */
function LineActions({ order: o, siblings, label, locale, busy, run, confirm }: {
  order: Order;
  siblings: readonly Order[];
  /** The variant, when the panel holds several lines. */
  label?: string;
  locale: Locale;
  busy: boolean;
  run: (action: Action) => Promise<boolean>;
  confirm: (value: OrderConfirmation) => void;
}) {
  const ow = { ...customerOrderCopy[locale], ...customerOrderDisclosureCopy[locale] };
  const gc = orderGroupCopy[locale];
  const extra = isExtra(o);
  const pendingRequests = (o.changeRequests ?? []).filter(request => request.status === "pending");
  // Which answer is on its way (request id and decision): that button says "Сохраняем…", both stay locked.
  const [responding, setResponding] = useState<{ id: string; decision: "approved" | "declined" } | null>(null);
  const respond = (requestId: string, decision: "approved" | "declined", expectedAmountDelta: number) => {
    if (responding) return;
    setResponding({ id: requestId, decision });
    void run({ type: "change-request-respond", id: o.id, requestId, decision, expectedAmountDelta })
      .then(ok => { if (ok) toast.success(ow.saveChanges); })
      .finally(() => setResponding(null));
  };
  // An answer that moves the order total is asked once more in the same dialog as a payment; the rest are sent at once.
  const answer = (request: ChangeRequest, decision: "approved" | "declined") => request.amountDelta !== 0
    ? confirm({ id: o.id, cancel: false, amount: Math.abs(request.amountDelta), change: { requestId: request.id, decision, delta: request.amountDelta, title: request.title } })
    : respond(request.id, decision, request.amountDelta);
  return <section className="order-x-action" aria-label={label ? `${gc.now} · ${label}` : gc.now}>
    <p className="order-x-eyebrow">{gc.now}{label && ` · ${label}`}</p>
    <CustomerExtraCharge order={o} locale={locale} busy={busy} onPay={charge => confirm({ id: o.id, cancel: false, amount: charge.amount, extraCharge: charge.id })} />
    {pendingRequests.map(request => <div className="order-x-action-item" key={request.id}>
      <AlertCircle size={20} aria-hidden="true" />
      <div>
        <h3>{request.title}</h3><p>{request.reason}</p>
        {request.warehouseServiceRequestId && <p className="micro">{lineCopy[locale].serviceOnly}</p>}
        {(request.previousValue || request.proposedValue) && <p className="change-values"><span>{request.previousValue || "—"}</span><ArrowRight size={16} aria-hidden="true" /><b>{request.proposedValue || "—"}</b></p>}
        {request.amountDelta !== 0 && <strong className="order-x-delta">{request.amountDelta > 0 ? "+" : "−"}{formatSum(Math.abs(request.amountDelta), locale)}</strong>}
        {request.insuranceDelta ? <p className="micro">{insuranceShare[locale](formatSum(Math.abs(request.insuranceDelta), locale))}</p> : null}
      </div>
      <div className="order-x-buttons">
        <button type="button" className="btn secondary" disabled={busy || Boolean(responding)} aria-busy={responding?.id === request.id && responding.decision === "declined"} onClick={() => answer(request, "declined")}>{responding?.id === request.id && responding.decision === "declined" ? ow.saving : ow.reject}</button>
        <button type="button" className="btn primary" disabled={busy || Boolean(responding)} aria-busy={responding?.id === request.id && responding.decision === "approved"} onClick={() => answer(request, "approved")}>{responding?.id === request.id && responding.decision === "approved" ? ow.saving : ow.confirm}</button>
      </div>
    </div>)}
    {/* Shown while a change request waits too: the доплата does not depend on it. One "why" line, the amount on the button. */}
    {extra && <div className="order-x-action-item">
      <Scale size={20} aria-hidden="true" />
      <div><h3>{extraWhy(o, siblings, locale)}</h3></div>
      <button type="button" className="btn primary" disabled={busy} onClick={() => confirm({ id: o.id, cancel: false, amount: extraAmount(o), storeShipping: Boolean(storeShippingExtra(o)), customs: !storeShippingExtra(o) && !warehouseExtra(o) })}>{gc.extraButton(formatSum(extraAmount(o), locale))}<ArrowRight size={16} aria-hidden="true" /></button>
    </div>}
  </section>;
}

/** The calculation of one line: its cost lines, invoices, weighing, store delivery and duty settlements, payment status. */
function LineCalculation({ order: o, storeCredited, locale, payment = true }: { order: Order; storeCredited: number; locale: Locale; /** Off when the parcel panel says the shared payment and consent once. */ payment?: boolean }) {
  const ow = { ...customerOrderCopy[locale], ...customerOrderDisclosureCopy[locale] };
  const kg = locale === "ru" || locale === "oz" ? "кг" : "kg";
  return <>
    <CostLines q={o.quote} storeReserveWaived={o.product.sourceShippingEstimated === true} locale={locale} promoCode={o.promo?.code} />
    <ExtraChargeHistory order={o} locale={locale} />
    {o.storeShippingSettlement && <div className={"order-x-note " + (storeShippingExtra(o) ? "warn" : "info")}>
      <Package size={18} aria-hidden="true" />
      <div>
        <b>{ow.managerConfirmed}</b>
        <p>{ow.actual}: {usdText(o.storeShippingSettlement.actualUsd, locale)} · {formatSum(o.storeShippingSettlement.actual, locale)}. {ow.reservedAtCheckout}: {formatSum(o.storeShippingSettlement.estimated, locale)}.</p>
        <p><strong>{o.storeShippingSettlement.refund ? (storeCredited ? `${ow.refundToBalance} ${formatSum(storeCredited, locale)}` : storeShippingNoRefund[locale](formatSum(o.storeShippingSettlement.refund, locale))) : o.storeShippingExtraApproved ? `${ow.extraApproved}: ${formatSum(o.storeShippingSettlement.extra, locale)}` : o.storeShippingSettlement.extra ? `${ow.needApprove} ${formatSum(o.storeShippingSettlement.extra, locale)}` : o.storeShippingSettlement.held && o.storeShippingSettlement.released ? `${locale === "ru" ? "В пределах резерва. Освобождается" : isUzbek(locale) ? uzText(locale, "Zaxira doirasida. Bo‘shatiladi") : "Within the reserve. Released"}: ${formatSum(o.storeShippingSettlement.released, locale)}` : ow.reserveMatch}</strong></p>
        {storeCredited > 0 && <Link className="order-x-link" href="/balance">{ow.balance}<ArrowRight size={14} aria-hidden="true" /></Link>}
      </div>
    </div>}
    {o.settlement && <div className={"order-x-note " + (warehouseExtra(o) ? "warn" : "info")}>
      <Scale size={18} aria-hidden="true" />
      <div>
        <b>{warehouseExtra(o) ? ow.shippingOver : o.settlement.refund ? ow.shippingCheaper : ow.shippingRecalculated}</b>
        <p>{ow.payableWeight}: {kgText(o.settlement.chargeableWeight, locale)} {kg}. {ow.cost}: {formatSum(o.settlement.shipping, locale)}.</p>
        <p><strong>{o.settlement.refund ? `${ow.refundToBalance} ${formatSum(o.settlement.refund, locale)}` : o.extraApproved ? `${ow.extraApproved}: ${formatSum(o.settlement.extra, locale)}` : o.settlement.extra ? `${ow.needApprove} ${formatSum(o.settlement.extra, locale)}` : ow.noExtra}</strong></p>
        {o.settlement.refund > 0 && <Link className="order-x-link" href="/balance">{ow.balance}<ArrowRight size={14} aria-hidden="true" /></Link>}
      </div>
    </div>}
    {/* The duty settled for this line; the estimate and "Atlas pays customs" are the checkout's (OrderGroupCard). */}
    {o.customsSettlement && <div className="order-x-note info"><Scale size={18} aria-hidden="true" /><div>
      <b>{calcCopy[locale].lines.customsDuty}</b>
      <p>{customsWords[locale].settled(formatSum(o.customsSettlement.actual, locale))} {o.customsSettlement.refund ? customsWords[locale].refund(formatSum(o.customsSettlement.refund, locale)) : o.customsSettlement.extra ? customsWords[locale].extra(formatSum(o.customsSettlement.extra, locale)) + (o.customsExtraApproved ? lineCopy[locale].dutyApproved : "") : ""}</p>
    </div></div>}
    {/* The payment status only: the provider note is said once, in the pay / доплата confirmation. */}
    {payment && <PaymentFacts order={o} locale={locale} />}
    {o.balanceUsed > 0 && <p className="micro">{ow.balanceUsed}: {formatSum(o.balanceUsed, locale)}</p>}
    {o.settlement && <p className="micro">{ow.actualWeight}: {kgText(o.settlement.actualWeight, locale)} {kg} · {ow.dimensional}: {kgText(o.settlement.dimensionalWeight, locale)} {kg}</p>}
  </>;
}

/** The payment status and the customs consent of a line (one checkout pays its lines together: said once per parcel). */
function PaymentFacts({ order: o, locale }: { order: Order; locale: Locale }) {
  const ow = { ...customerOrderCopy[locale], ...customerOrderDisclosureCopy[locale] };
  const c = ordersCopy[locale];
  const gc = orderGroupCopy[locale];
  return <>
    {o.payment && <dl className="order-x-details"><div><dt>{c.payment}</dt><dd>{o.cancelled ? ow.cancelled : isPaymentDueOnReceipt(o) ? receiptPaymentCopy[locale].label : o.payment.status === "pending" ? gc.awaitingPayment : o.payment.status === "paid" ? gc.pay.paid : gc.pay.refunded}<small>{o.payment.id}</small></dd></div></dl>}
    {o.customsConsent && <p className="micro">{ow.customsAccepted}: {formatDateTime(o.customsConsent.acceptedAt, locale)}.</p>}
  </>;
}

/**
 * The details of a store parcel, mobile-first. A parcel of one line opens from its variant row; a parcel of several lines
 * (two colors of one model, two models of one store) lists them as plain rows and opens from one "Подробности посылки"
 * row below them (owner, 11 October 2026): one stage track, one delivery, the services ticked, one latest event, one
 * history, instead of the same six steps once per line. Calculation, approvals, documents and history fold away below.
 */
function CustomerOrderLine({ lines, panelId, progress = true, siblings, showThumb, headerStage, sharedDelivery = false, locale, pricing, busy, photoBusy, expanded, onToggle, run, confirm, loadPhoto, storeCredited, cancellation }: {
  /** The lines of this panel: one, or every line of a store parcel. */
  lines: Order[];
  /** The panel's element id when it holds several lines (a single line uses its order id). */
  panelId: string;
  /** Off when the checkout heading's stage track already shows this parcel's stage (one store parcel). */
  progress?: boolean;
  /** The stage the checkout heading shows (`groupStageText`): a row at that very stage does not repeat it. */
  headerStage?: string;
  /** All lines of the checkout: parcel-wide service requests kept on another line still cover these. */
  siblings: readonly Order[];
  /** The variants of this model have different photos (colors): show the line's own (single-line panels). */
  showThumb: boolean;
  /** The checkout card already names the recipient and address (`OrderGroup.delivery`): do not repeat them here. */
  sharedDelivery?: boolean;
  locale: Locale;
  pricing: Pricing;
  busy: boolean;
  /** The photo of that very line is loading (other lines stay usable). */
  photoBusy: (order: Order) => boolean;
  expanded: boolean;
  onToggle: (open: boolean) => void;
  run: (action: Action) => Promise<boolean>;
  confirm: (value: OrderConfirmation) => void;
  loadPhoto: (order: Order) => void;
  /** Store-delivery difference actually credited to the balance (legacy orders without a separate hold). */
  storeCredited: (order: Order) => number;
  cancellation: (order: Order) => ReturnType<typeof cancellationAmounts>;
}) {
  const ow = { ...customerOrderCopy[locale], ...customerOrderDisclosureCopy[locale] };
  const c = ordersCopy[locale];
  const gc = orderGroupCopy[locale];
  const pc = parcelCopy[locale];
  const statuses = localizedParcelStages(locale);
  const o = lines[0];
  const many = lines.length > 1;
  const label = (line: Order) => many ? readableVariant(line.variant, line.product.sourceOptions) || gc.noVariant : undefined;
  const live = lines.filter((line) => !line.cancelled);
  // One stage track for the parcel: its least advanced live line (rows say their own stage when it differs).
  const lead = live.reduce<Order | undefined>((first, line) => !first || parcelStageOf(line) < parcelStageOf(first) ? line : first, undefined) ?? o;
  const leadStage = parcelStageOf(lead);
  const waitsPayment = live.some((line) => line.payment?.status === "pending" && !isPaymentDueOnReceipt(line));
  const pickupReady = parcelReadyForPickup(live);
  const acting = lines.filter((line) => lineState(line, locale).needsAction);
  const needsAction = acting.length > 0;
  const items = live.reduce((sum, line) => sum + line.quantity, 0);
  const payable = orderCustomerTotal(o);
  const { stage } = lineState(o, locale);
  const history = [...new Map(lines.flatMap((line) => line.history).map((entry) => [`${entry.at}|${entry.code ?? ""}|${entry.text ?? ""}`, entry] as const)).values()].sort((a, b) => b.at - a.at);
  const latest = history[0];
  const resolvedRequests = lines.flatMap((line) => (line.changeRequests ?? []).filter(request => request.status !== "pending").reverse());
  const tracks = parcelTracking(live);
  // One checkout pays its lines together: the same payment and customs consent are said once under the lines.
  const sharedPayment = many && new Set(lines.map((line) => `${line.payment?.id ?? ""}|${line.payment?.status ?? ""}|${line.cancelled}|${line.customsConsent?.acceptedAt ?? ""}`)).size === 1;
  const notes = [...new Set(lines.map((line) => line.note?.trim()).filter((note): note is string => Boolean(note)))];
  // Delivery speed of the order's quote snapshot (orders placed before the choice are express); days by dispatch region.
  const speed = lead.quote.deliverySpeed ?? legacyDeliverySpeed;
  const region = deliveryRegions.find(item => item.countries.includes(lead.product.country ?? "США"))?.id as DeliveryRegion | undefined;
  const days = region ? deliveryDaysFor(pricing, region, speed) : null;
  const where = lead.delivery ? [lead.delivery.city || lead.delivery.region, lead.delivery.address].filter(Boolean).join(", ") : "";
  // A line waiting for the customer (an extra payment, a change to answer) opens by itself: its buttons were behind
  // the fold and "Your action is needed" pointed at nothing visible (27 October 2026).
  return <details className={"og-line" + (many ? " og-parcel-more" : "")} open={needsAction || undefined} id={many ? panelId : o.id} data-action={needsAction || undefined} data-cancelled={(!many && o.cancelled) || undefined} onToggle={event => onToggle(event.currentTarget.open)}>
    {many
      ? <summary className="og-line-summary og-parcel-summary" aria-label={`${pc.details}: ${itemCount(items, locale)}${needsAction ? `, ${gc.action(acting.length)}` : ""}`}>
        <span className="og-line-variant">{pc.details}</span>
        <span className="og-line-qty">{itemCount(items, locale)}</span>
        <span className="og-line-flags">{needsAction && <span className="order-x-status warn">{gc.action(acting.length)}</span>}</span>
        <ChevronDown className="og-line-chevron" size={18} aria-hidden="true" />
      </summary>
      : <summary className="og-line-summary" aria-label={`${gc.line(o.id)}: ${readableVariant(o.variant, o.product.sourceOptions) || gc.noVariant}, ${c.quantity(o.quantity)}, ${stage}${needsAction ? `, ${gc.action(1)}` : ""}`}>
        {lineCells(o, showThumb, headerStage, locale)}
        <ChevronDown className="og-line-chevron" size={18} aria-hidden="true" />
      </summary>}
    {(expanded || needsAction) && <div className="order-x-body og-line-body">
      {!many && <div className="og-line-head">
          <div className="og-line-what">
            {/* The line's summary just above names the product, variant and quantity; the open line does not say them again. */}
            <span className="og-line-links">
              {/* The store link lives on the model header above; only the photo loader stays per line. */}
              {o.product.sourceUrl && !o.product.image && <button type="button" className="text-button" disabled={photoBusy(o)} onClick={() => loadPhoto(o)}>{photoBusy(o) ? ow.loadingPhoto : ow.loadPhoto}</button>}
            </span>
          </div>
          <p className="og-line-id"><span className="sr-only">{c.orderNumber}: </span><span className="order-x-id">{o.id}</span><CopyText text={o.id} locale={locale} /></p>
        </div>}

      {acting.map((line) => <LineActions key={line.id} order={line} siblings={siblings} label={label(line)} locale={locale} busy={busy} run={run} confirm={confirm} />)}

      {!live.length ? <p className="order-x-note muted">{ow.cancelled}</p> : progress && <section className="og-progress" aria-label={c.progress}>
        {/* Nothing is bought before the payment: "Ожидает оплаты", then the buyout — not "Ожидает выкупа". */}
        <p className="og-progress-text">{waitsPayment ? <><b>{c.stage(1, statuses.length)} · {gc.awaitingPayment}</b><small>{gc.nextBuyout}</small></> : <><b>{c.stage(leadStage + 1, statuses.length)} · {pickupReady ? pickupReadyCopy[locale] : statuses[leadStage]}</b>{!pickupReady && leadStage < statuses.length - 1 && <small>{gc.next(statuses[leadStage + 1])}</small>}</>}</p>
        <span className="og-progress-bar" aria-hidden="true">{statuses.map((name, index) => <span key={name} data-state={index < leadStage ? "done" : index === leadStage ? "current" : "next"} />)}</span>
        <ol className="order-x-steps og-steps">{statuses.map((name, index) => <li key={name} data-state={index < leadStage ? "done" : index === leadStage ? "current" : "next"} aria-current={index === leadStage ? "step" : undefined}><span aria-hidden="true">{index < leadStage ? <Check size={12} /> : index + 1}</span>{waitsPayment && index === 0 ? gc.awaitingPayment : pickupReady && index === leadStage ? pickupReadyCopy[locale] : name}</li>)}</ol>
      </section>}

      <dl className="order-x-details og-facts">
        {lead.delivery && !sharedDelivery && <div><dt>{gc.recipient}</dt><dd>{lead.delivery.recipient}{where && <small>{where}</small>}{lead.delivery.phone && <a className="order-x-link" href={`tel:${lead.delivery.phone.replace(/[^\d+]/g, "")}`}>{lead.delivery.phone}</a>}</dd></div>}
        <div><dt>{gc.delivery}</dt><dd>{gc.speed[speed]}{days && <small>{gc.days(days[0], days[1])}</small>}</dd></div>
        <ParcelServices lines={lines} siblings={siblings} locale={locale} />
        {/* The line's sum is on its row already: repeat it here only when it moved since the checkout. */}
        {!many && payable !== o.quote.total && <div><dt>{c.total}</dt><dd><b><Money value={payable} locale={locale} /></b><small>{c.atCheckout(formatSum(o.quote.total, locale))}</small></dd></div>}
        {tracks.map((track) => <div key={JSON.stringify([track.carrier, track.trackingNumber])}><dt>{c.tracking}</dt><dd>{track.carrier}<span className="order-x-track"><span className="order-x-id">{track.trackingNumber}</span><CopyText what="tracking" text={track.trackingNumber} locale={locale} /></span><small>{track.events.at(-1)?.status ?? ow.parcelRegistered}{track.warehouseCode ? ` · ${locale === "ru" ? "склад" : isUzbek(locale) ? uzText(locale, "ombor") : "warehouse"} ${track.warehouseCode}` : ""}</small></dd></div>)}
      </dl>

      {latest && <p className="og-latest"><Clock3 size={16} aria-hidden="true" /><span><b>{gc.latest}</b> · <time dateTime={isoTime(latest.at)}>{formatDateTime(latest.at, locale)}</time><span className="og-latest-text">{renderHistory(latest, locale)}</span></span></p>}

      {notes.map((note) => <div className="order-x-note muted" key={note}><MessageSquareText size={18} aria-hidden="true" /><div><b>{calcCopy[locale].blocks.comment}</b><p>{note}</p></div></div>)}
      {lines.filter((line) => line.warehouseInspection).map((line) => { const inspection = line.warehouseInspection!; return <div key={line.id} className={"order-x-note " + (inspection.condition === "ok" ? "ok" : "warn")}>
        <Package size={18} aria-hidden="true" />
        <div>
          <b>{inspection.condition === "ok" ? ow.warehouseDone : ow.warehouseProblem}{label(line) && ` · ${label(line)}`}</b>
          <p>{ow.received}: {inspection.quantityReceived} {locale === "ru" ? "шт." : isUzbek(locale) ? uzText(locale, "dona") : "pcs"}{inspection.packageGroup ? ` · ${locale === "ru" ? "группа" : isUzbek(locale) ? uzText(locale, "guruh") : "group"} ${inspection.packageGroup}` : ""}</p>
          {inspection.services.length > 0 && <p>{lineCopy[locale].intake}: {inspection.services.map(tag => intakeTagCopy[tag][locale]).join(", ")}.</p>}
          {inspection.notes && <p>{inspection.notes}</p>}
        </div>
      </div>; })}

      <details className="order-x-more">
        <summary>{gc.calculation}</summary>
        <div className="order-x-more-body">
          {lines.map((line) => many
            ? <section className="og-calc-line" key={line.id} aria-label={label(line)}>
              <p className="og-calc-line-head"><b>{label(line)}</b><span className="order-x-id">{line.id}</span></p>
              <LineCalculation order={line} storeCredited={storeCredited(line)} locale={locale} payment={!sharedPayment} />
            </section>
            : <LineCalculation key={line.id} order={line} storeCredited={storeCredited(line)} locale={locale} />)}
          {sharedPayment && <PaymentFacts order={o} locale={locale} />}
        </div>
      </details>

      {resolvedRequests.length > 0 && <details className="order-x-more order-x-agreements">
        <summary>{gc.agreements(resolvedRequests.length)}</summary>
        <div className="order-x-more-body">
          <ul>{resolvedRequests.map(request => <li key={request.id}><span className={"order-x-status " + (request.status === "approved" ? "ok" : "muted")}>{request.status === "approved" ? ow.approved : ow.declined}</span><b>{request.title}</b>{request.amountDelta !== 0 && <small>{request.amountDelta > 0 ? "+" : "−"}{formatSum(Math.abs(request.amountDelta), locale)}</small>}</li>)}</ul>
        </div>
      </details>}

      {lines.map((line) => <CustomerParcelClaim key={`claim-${line.id}`} order={line} locale={locale} busy={busy} run={run} label={label(line)} />)}
      {lines.map((line) => <CustomerWarehouseServices key={`services-${line.id}`} order={line} parcel={parcelServicesFor(siblings, line.id)} pricing={pricing} locale={locale} busy={busy} run={run} label={label(line)} />)}
      <OrderDocuments orderId={o.id} orderIds={lines.map((line) => line.id)} operatorMode={false} locale={locale} />

      <details className="order-x-more">
        <summary>{gc.history(history.length)}</summary>
        <div className="order-x-more-body">
          <ol className="order-x-history">{history.map((entry, index) => <li key={`${entry.at}-${entry.code ?? ""}-${history.length - index}`}><time dateTime={isoTime(entry.at)}>{formatDateTime(entry.at, locale)}</time><p>{renderHistory(entry, locale)}</p></li>)}</ol>
        </div>
      </details>
      {/* Several lines: their numbers last, for support, each copied in one tap. */}
      {many && <ul className="og-line-ids" aria-label={pc.lines}>{lines.map((line) => <li key={line.id}>
        <span className="og-line-ids-variant">{readableVariant(line.variant, line.product.sourceOptions) || gc.noVariant}</span>
        {line.product.sourceUrl && !line.product.image && <button type="button" className="text-button" disabled={photoBusy(line)} onClick={() => loadPhoto(line)}>{photoBusy(line) ? ow.loadingPhoto : ow.loadPhoto}</button>}
        <span className="og-line-id"><span className="sr-only">{c.orderNumber}: </span><span className="order-x-id">{line.id}</span><CopyText text={line.id} locale={locale} /></span>
      </li>)}</ul>}
      {live.filter((line) => line.status === 0).map((line) => <button type="button" className="text-button" key={line.id} disabled={busy} onClick={() => {
        const { internal, manual } = cancellation(line);
        confirm({ id: line.id, cancel: true, amount: internal, manualRefund: manual });
      }}>{many ? `${cancellationCopy[locale].line} · ${label(line) || line.id}` : ow.cancelOrder}</button>)}
      {/* "Заказать снова" and "Вопрос по заказу" are the checkout's, once per card (OrderGroupCard). */}
    </div>}
  </details>;
}


/**
 * One checkout as one card, a single line included: the heading answers when, how much, how many, at which stage and
 * whether the customer must act; then a section per store parcel, a block per model, and a row per variant.
 */
function OrderGroupCard({ group, locale, pricing, busy, allowanceUsd, passports, parcel, onPay, entries }: {
  group: OrderGroup;
  locale: Locale;
  /** The rate that turns the customs estimate into soums: one big sum in soums, the dollars small. */
  pricing: Pricing;
  busy: boolean;
  /** The recipient's monthly allowance used, once per checkout (every live line shares the recipient). */
  allowanceUsd?: number;
  /** Recipients of this checkout whose passport is still missing: a calm note after the payment, once per recipient. */
  passports: { id: string; name: string }[];
  /** The details panel of a store parcel: one line with its own row, or several lines behind one "Подробности посылки". */
  parcel: (lines: Order[], panelId: string, showThumb: boolean, headerStage: string) => ReactNode;
  onPay: (group: OrderGroup) => void;
  entries: State["entries"];
}) {
  const gc = orderGroupCopy[locale];
  const pc = parcelCopy[locale];
  const c = ordersCopy[locale];
  const stores = groupStoreNames(group, locale);
  const live = group.orders.length - group.cancelled;
  const liveOrders = group.orders.filter((order) => !order.cancelled);
  const pickupReady = parcelReadyForPickup(liveOrders);
  const stage = pickupReady ? { label: pickupReadyCopy[locale], tone: "ok", summary: undefined } : groupStageText(group, locale);
  const receipt = receiptPaymentCopy[locale];
  const dueOnReceipt = liveOrders.some(isPaymentDueOnReceipt);
  const receiptDue = dueOnReceipt ? receiptPaymentAmount(group.orders,entries) : 0;
  const title = gc.title(formatShortDate(group.createdAt, locale));
  // "Итого" only when it adds something: several lines, and not the very amount the payment card asks for.
  const showTotal = group.stage !== "cancelled" && live > 1 && group.payment?.amount !== group.payable;
  // One line under the heading: what happens next (or that the customer decides first).
  const next = pickupReady || group.stage === "cancelled" || group.parcelStage === undefined || group.parcelStage >= deliveredStage ? "" : group.payment ? gc.nextBuyout : group.attention > 0 ? gc.nextDecision : gc.nextStep[group.parcelStage] ?? "";
  // The stage track replaces the stage badge while the checkout lives; "Дальше: склад примет посылку" → a label and the step.
  // Eight parcel stages since 1 November 2026 (domain.ts parcelStageOf).
  const statuses = localizedParcelStages(locale);
  const track = group.stage !== "cancelled" && group.parcelStage !== undefined;
  const trackAt = group.payment ? 0 : Math.min(group.parcelStage ?? 0, statuses.length - 1);
  const nextSplit = next.indexOf(": ");
  const nextLabel = nextSplit > 0 ? next.slice(0, nextSplit) : "";
  const nextText = nextSplit > 0 ? next.slice(nextSplit + 2) : next;
  // A finished purchase invites the next one: one "Заказать снова" for a single product link, else one per model.
  const finished = group.stage === "done";
  const links = [...new Set(liveOrders.map((order) => order.product.sourceUrl).filter((url): url is string => Boolean(url)))];
  const reorderHref = (url: string) => `/order-by-link?url=${encodeURIComponent(url)}`;
  // The customs estimate is the checkout's (one cart estimate on every line): said once, not per line.
  const customs = group.status !== undefined && group.status < 5 ? liveOrders.find((order) => order.customs && !order.customsSettlement && (order.customs.helpRequested || order.customs.dutiableUsd > 0))?.customs : undefined;
  const ship = group.stage !== "cancelled" ? group.delivery : undefined;
  const allowanceLimit = pricing.customsAllowanceUsd ?? courierAllowanceUsd;
  const allowanceOver = allowanceUsd !== undefined && allowanceUsd > allowanceLimit ? "order-x-over" : undefined;
  const allowance = allowanceUsd !== undefined && <span className={allowanceOver}>{c.allowance}: {c.allowanceValue(allowanceUsd, allowanceLimit)}</span>;
  const allowanceFigures = allowanceUsd !== undefined && <span className={allowanceOver}>{c.allowanceValue(allowanceUsd, allowanceLimit)}</span>;
  return <section className="order-group" data-stage={group.stage} aria-label={title}>
    <header className="order-group-head">
      <div className="order-group-main">
        {/* The total beside the date: the side column keeps the recipient and the passport, the heading has no empty corner. */}
        <span className="og-title-row"><h2 className="order-group-title">{title}</h2>{showTotal && <span className="order-group-sum"><small>{gc.total}</small><strong><Money value={group.payable} locale={locale} /></strong></span>}</span>
        <small>{[itemCount(group.items || live, locale), stores.join(", ")].filter(Boolean).join(" · ")}</small>
        {/* One order: its number on the card for support, copied in one tap. Several keep theirs on each line. */}
        {group.orders.length === 1 && <span className="og-head-id"><span className="sr-only">{c.orderNumber}: </span><span className="order-x-id">{group.orders[0].id}</span><CopyText text={group.orders[0].id} locale={locale} /></span>}
        {(!track || group.attention > 0 || (group.cancelled > 0 && group.stage !== "cancelled")) && <span className="order-group-badges">
          {!track && <span className={"order-x-status " + stage.tone}>{stage.label}</span>}
          {group.attention > 0 && <span className="order-x-status warn"><AlertCircle size={14} aria-hidden="true" />{gc.action(group.attention)}</span>}
          {group.cancelled > 0 && group.stage !== "cancelled" && <span className="order-x-status muted">{gc.cancelledLines(group.cancelled)}</span>}
        </span>}
        {/* The checkout's stage as a track (since 11 October 2026): six steps named on a wide screen, what comes next beside it. */}
        {track && <div className="og-track">
          <p className="og-track-text">
            <b>{c.stage(trackAt + 1, statuses.length)}<span className="og-track-name"> · {stage.label}</span></b>
            {stage.summary ? <span className="og-track-next">{stage.summary}</span> : nextText && <span className="og-track-next">{nextLabel && <small>{nextLabel}</small>}{nextText}</span>}
          </p>
          <ol className="og-track-steps" aria-label={c.progress}>{statuses.map((name, index) => <li key={name} data-state={index < trackAt || group.parcelStage === deliveredStage ? "done" : index === trackAt ? "current" : "next"} aria-current={index === trackAt ? "step" : undefined}><span>{group.payment && index === 0 ? gc.awaitingPayment : pickupReady && index === trackAt ? pickupReadyCopy[locale] : name}</span></li>)}</ol>
        </div>}
        {finished && <span className="og-head-actions">
          {links.length === 1 && <Link className="btn secondary" href={reorderHref(links[0])}><RotateCcw size={16} aria-hidden="true" />{gc.reorder}</Link>}
          <Link className="cabinet-text-btn" href="/order-by-link">{gc.byLink}<ArrowRight size={16} aria-hidden="true" /></Link>
        </span>}
      </div>
      {/* Beside the heading, not under it: the total, who receives the parcel and the passport customs still needs. */}
      {(ship || passports.length > 0) && <div className="og-side">
        {ship && <div className="og-ship">
          <MapPin size={16} aria-hidden="true" />
          <p>
            <span className="og-ship-who"><span className="sr-only">{gc.recipient}: </span><b>{ship.profile.recipient}</b>{ship.profile.phone && <a className="order-x-link" href={`tel:${ship.profile.phone.replace(/[^\d+]/g, "")}`}>{ship.profile.phone}</a>}</span>
            {/* The address and the delivery speed on lines of their own: a wrapped line never ends on «кв. 5 ·». */}
            <small>{[ship.profile.city || ship.profile.region, ship.profile.address].filter(Boolean).join(", ")}</small>
            <small>{gc.speed[ship.speed]}</small>
          </p>
          {/* For a message to a courier or a relative: name, phone, address and postal code in one line. */}
          <CopyText what="address" locale={locale} text={shipAddressText(ship.profile)} />
        </div>}
        {/* Not needed to pay: customs needs it before shipping. Beside the recipient it is about, the name is not repeated. */}
        {passports.map((passport) => <div className="orders-passport og-passport" key={passport.id} role="note">
          <IdCard size={16} aria-hidden="true" />
          <p>{ship && passport.name.trim() === ship.profile.recipient.trim() ? gc.passportHere : gc.passport(passport.name)}</p>
          <Link className="order-x-link" href={`/account/documents?recipient=${encodeURIComponent(passport.id)}`}>{gc.passportAction}<ArrowRight size={14} aria-hidden="true" /></Link>
        </div>)}
      </div>}
    </header>
    {group.payment && <div className="order-x-action-item og-pay">
      <CreditCard size={20} aria-hidden="true" />
      <div>
        {/* Level 2 for screen readers: the group card has no heading of its own above this one. */}
        <h3>{gc.payTitle}</h3>
        {/* The balance part is said here, so "Итого" or a row's sum above the button never reads as a different bill. */}
        <p>{gc.payCovers(itemCount(group.orders.reduce((sum, order) => sum + (!order.cancelled && order.payment?.status === "pending" && !isPaymentDueOnReceipt(order) ? order.quantity : 0), 0), locale))}{group.payment.fromBalance ? ` ${gc.payBalance(formatSum(group.payment.fromBalance, locale))}` : ""}</p>
      </div>
      {group.batchId&&group.orders.some(order=>order.manualCheckout) ? <Link className="btn primary" href={'/cart/checkout?placed='+encodeURIComponent(group.batchId)}>{launchCopy[locale].proceed}<ArrowRight size={16} aria-hidden="true"/></Link> : <button type="button" className="btn primary" disabled={busy} onClick={() => onPay(group)}>{gc.payButton(formatSum(group.payment.amount, locale))}<ArrowRight size={16} aria-hidden="true" /></button>}
    </div>}
    {dueOnReceipt && <section className="og-customs og-receipt" aria-label={receipt.label}>
      <span className="og-customs-icon" aria-hidden="true"><Wallet size={18} /></span>
      <div className="og-customs-main"><b>{receipt.label}</b><small>{receipt.pending}</small></div>
      <div className="og-customs-side"><strong className="og-customs-sum"><small>{receipt.amount}</small><Money value={receiptDue} locale={locale}/></strong></div>
    </section>}
    {group.stores.map((store) => {
      // Several lines of one store parcel (two colors, two models) share one block and one details panel (owner, 11 October 2026).
      const lines = store.models.flatMap((model) => model.orders);
      const many = lines.length > 1;
      const panelId = `parcel-${lines[0].id}`;
      const storeReady = parcelReadyForPickup(lines);
      const hasTracking = lines.some((line) => !line.cancelled && line.parcel);
      return <div className="order-group-store" key={store.key}>
        <div className="og-store-head">
          <p className="order-group-store-title"><Package size={16} aria-hidden="true" />{gc.from(storeGroupName(store, locale), store.country && !storeGroupName(store, locale).includes(store.country) ? countryLabel(store.country, locale) : "")}</p>
          {group.stores.length > 1 && <small>{itemCount(store.items, locale)} · <Money value={store.payable} locale={locale} /></small>}
          {(storeReady || hasTracking) && <div className="og-store-status">
            {storeReady && !pickupReady && <span className="order-x-status ok">{pickupReadyCopy[locale]}</span>}
            <Link className="order-x-link" href={parcelPath(lines[0].id)}>{profileCopy[locale].hub.openParcel}<ArrowRight size={16} aria-hidden="true" /></Link>
          </div>}
        </div>
        <article className="og-model" data-parcel={many || undefined}>
          {store.models.map((model) => {
            const showThumb = new Set(model.orders.map((order) => order.product.image ?? "")).size > 1;
            const brand = shownBrand(model.product.brand); const meta = [brand && brand !== storeShortName(store) ? brand : "", model.orders.length > 1 ? itemCount(model.items, locale) : ""].filter(Boolean).join(" · ");
            return <Fragment key={model.key}>
              <div className="og-model-head">
                <span className="og-model-photo"><ProductImage product={model.product} decorative locale={locale} size={160} /></span>
                <span className="og-model-main">
                  <b className="og-model-name">{productTitle(model.product.name, model.product.brand)}</b>
                  {meta && <small>{meta}</small>}
                </span>
                {model.product.sourceUrl && <a className="order-x-link og-store-link" href={model.product.sourceUrl} target="_blank" rel="noopener noreferrer">{gc.openIn(storeShortName(store))}<ArrowUpRight size={14} aria-hidden="true" /></a>}
                {finished && links.length > 1 && model.product.sourceUrl && <Link className="cabinet-text-btn og-model-reorder" href={reorderHref(model.product.sourceUrl)}><RotateCcw size={16} aria-hidden="true" />{gc.reorder}</Link>}
              </div>
              <div className="og-lines">{many
                ? model.orders.map((order) => <OrderLineRow key={order.id} order={order} showThumb={showThumb} headerStage={stage.label} panelId={panelId} locale={locale} />)
                : parcel(model.orders, model.orders[0].id, showThumb, stage.label)}</div>
            </Fragment>;
          })}
          {many && <div className="og-lines og-parcel-foot">{parcel(lines, panelId, false, stage.label)}</div>}
        </article>
      </div>;
    })}
    {/* Customs, once per checkout: what is above the allowance, the estimate on the right, and who pays it. */}
    {(customs || allowance) && <div className="og-customs" data-atlas={customs?.helpRequested || undefined}>
      <span className="og-customs-icon" aria-hidden="true"><Scale size={18} /></span>
      <div className="og-customs-main">
        <b>{customs ? customs.helpRequested ? customsWords[locale].helpTitle : calcCopy[locale].customs.title : c.allowance}</b>
        {customs
          ? <small>{[customs.dutiableUsd > 0 ? pc.customsOver(usdText(customs.dutiableUsd, locale)) : "", customs.helpRequested ? customs.dutiableUsd > 0 ? pc.customsAtlasSettle : pc.customsWithin : pc.customsSelf].filter(Boolean).join(" · ")}</small>
          : allowanceFigures && <small>{allowanceFigures}</small>}
      </div>
      {customs && <div className="og-customs-side">
        {customs.dutiableUsd > 0 && <strong className="og-customs-sum"><small>{pc.estimate}</small>≈ {formatSum(customsDutyAmount(customs, pricing), locale)}<small>{usdText(customs.estimateUsd, locale)}</small></strong>}
        {customs.helpRequested && <span className="order-x-status ok"><Check size={14} strokeWidth={3} aria-hidden="true" />{pc.customsBadge}</span>}
      </div>}
      {customs && allowance && <p className="og-customs-allowance">{allowance}</p>}
    </div>}
    {/* No "cancel order" button for customers (owner's decision, 6 October 2026): cancellation goes through support or an operator. */}
    <div className="order-x-actions og-group-foot">
      <Link className="cabinet-text-btn" href={`/account?order=${encodeURIComponent(group.orders[0].id)}#support`}><MessageCircle size={16} aria-hidden="true" />{c.ask}</Link>
    </div>
  </section>;
}

const orderDeskCopy={
 ru:{title:'Заказы',description:'Очередь по этапам и карточка каждого заказа.',admin:'В админку',stage:'Этап',all:'Все этапы',result:(shown:number,total:number)=>`${shown} из ${total}`,sections:'Разделы заказа',work:'Обработка',quote:'Смета',contact:'Клиент',history:'История и файлы',events:'Хронология заказа',client:'Открыть профиль клиента',checkout:'Заявка',quotePrevious:'Сохранённый расчёт',search:'Номер, товар, клиент или трек-номер',unavailable:'Не удалось обновить очередь'},
 uz:{title:'Buyurtmalar',description:'Bosqichlar bo‘yicha navbat va har bir buyurtma kartasi.',admin:'Boshqaruvga',stage:'Bosqich',all:'Barcha bosqichlar',result:(shown:number,total:number)=>`${shown} / ${total}`,sections:'Buyurtma bo‘limlari',work:'Amallar',quote:'Smeta',contact:'Mijoz',history:'Tarix va fayllar',events:'Buyurtma voqealari',client:'Mijoz profilini ochish',checkout:'Ariza',quotePrevious:'Saqlangan hisob',search:'Raqam, tovar, mijoz yoki trek-raqam',unavailable:'Navbatni yangilab bo‘lmadi'},
 en:{title:'Orders',description:'Queue by stage and details for each order.',admin:'Admin overview',stage:'Stage',all:'All stages',result:(shown:number,total:number)=>`${shown} of ${total}`,sections:'Order sections',work:'Process',quote:'Quote',contact:'Customer',history:'History & files',events:'Order timeline',client:'Open customer profile',checkout:'Request',quotePrevious:'Saved estimate',search:'Number, product, buyer or tracking number',unavailable:'Could not refresh the queue'},
};

const operationsCopy=/*@__PURE__*/withCyrillic({
  ru: {
    allOrders:"Все", search:"Номер, имя, телефон или адрес", searchHint:"Также ищет по товару, номеру заявки и трек-номеру.",
    writeTelegram:"Написать в Telegram", missingTelegram:"Нет подтверждённого ника Telegram",
    searchTelegram:"Telegram — ник с @ или без него, либо ссылка t.me.", delivery:"Адрес доставки", clear:"Сбросить фильтры",
    task:"Задача", allTasks:"Все задачи", taskNames:{new:"Ждут принятия",prepayment:"Ждут предоплаты",tracking:"Нужен трек-номер",pickup:"Готовы к выдаче"},
    sort:"Порядок", newest:"Сначала новые", oldest:"Сначала ранние",
    loading:"Загружаем заказы…", newRequest:"Ждёт принятия", accepted:"Заявка принята", accept:"Принять заявку",
    acceptTitle:"Принять заявку?", acceptBody:"Беру заявку в работу. Проверю позиции и условия заказа.",
    verified:"Клиент подтвердил в Telegram", unverified:"Ожидает подтверждения клиента в Telegram",
    receiptRemove:"Переключить на предоплату",
    receiptAssignBody:"Сумма к оплате за все ожидающие позиции этой заявки. Клиент увидит, что её нужно оплатить при получении.",
    receiptRemoveBody:"Клиент снова увидит, что оплату нужно согласовать до выкупа.",
    recordTitle:"Отметить полученную оплату?", recordBody:"Подтверждаю получение указанной суммы за позиции этой заявки.",
    recordReceipt:"Отметить оплату при получении", receiptWait:"Оплата отмечается при передаче всех ожидающих позиций этой заявки.",
    deliveryAfterPayment:"Перед подтверждением доставки отметьте полученную оплату.",
    paymentWait:"Сначала примите заявку или дождитесь подтверждения клиента в Telegram.",
    pendingAmount:"К оплате", back:"Отмена", positions:"Позиций", actionFailed:"Действие не сохранено. Проверьте актуальные данные и повторите.",
  },
  uz: {
    allOrders:"Barchasi", search:"Raqam, ism, telefon yoki manzil", searchHint:"Mahsulot, ariza raqami va trek-raqam orqali ham qidiradi.",
    writeTelegram:"Telegramda yozish", missingTelegram:"Tasdiqlangan Telegram nomi yo‘q",
    searchTelegram:"Telegram nomini @ bilan yoki usiz yoki t.me havolasini kiriting.", delivery:"Yetkazish manzili", clear:"Filtrlarni tozalash",
    task:"Vazifa", allTasks:"Barcha vazifalar", taskNames:{new:"Qabul kutilmoqda",prepayment:"Oldindan to‘lov kutilmoqda",tracking:"Trek raqami kerak",pickup:"Topshirishga tayyor"},
    sort:"Tartib", newest:"Yangi buyurtmalar avval", oldest:"Eski buyurtmalar avval",
    loading:"Buyurtmalar yuklanmoqda…", newRequest:"Qabul kutilmoqda", accepted:"Ariza qabul qilindi", accept:"Arizani qabul qilish",
    acceptTitle:"Arizani qabul qilasizmi?", acceptBody:"Ariza bilan ishlashni boshlayman. Pozitsiyalar va shartlarni tekshiraman.",
    verified:"Mijoz Telegramda tasdiqladi", unverified:"Telegramda mijoz tasdig‘i kutilmoqda",
    receiptRemove:"Oldindan to‘lovga qaytarish",
    receiptAssignBody:"Arizadagi barcha kutilayotgan pozitsiyalar uchun to‘lanadigan summa. Xaridor uni olganda to‘lash kerakligini ko‘radi.",
    receiptRemoveBody:"Xaridor sotib olishdan oldin to‘lovni kelishish kerakligini ko‘radi.",
    recordTitle:"Olingan to‘lovni qayd etasizmi?", recordBody:"Ushbu ariza pozitsiyalari uchun ko‘rsatilgan summa olindi.",
    recordReceipt:"Olgandagi to‘lovni qayd etish", receiptWait:"Ushbu arizaning barcha kutilayotgan pozitsiyalari topshirilganda to‘lov qayd etiladi.",
    deliveryAfterPayment:"Yetkazilganini tasdiqlashdan oldin olingan to‘lovni qayd eting.",
    paymentWait:"Avval arizani qabul qiling yoki Telegramda mijoz tasdig‘ini kuting.",
    pendingAmount:"To‘lov summasi", back:"Bekor qilish", positions:"Pozitsiyalar", actionFailed:"Amal saqlanmadi. Joriy ma’lumotlarni tekshirib, qayta urining.",
  },
  en: {
    allOrders:"All", search:"Number, name, phone or address", searchHint:"Also searches by product, request number and tracking number.",
    writeTelegram:"Message on Telegram", missingTelegram:"No verified Telegram username",
    searchTelegram:"Search Telegram by username with or without @, or by t.me link.", delivery:"Delivery address", clear:"Clear filters",
    task:"Task", allTasks:"All tasks", taskNames:{new:"Awaiting acceptance",prepayment:"Awaiting prepayment",tracking:"Tracking needed",pickup:"Ready for pickup"},
    sort:"Sort", newest:"Newest first", oldest:"Oldest first",
    loading:"Loading orders…", newRequest:"Awaiting acceptance", accepted:"Request accepted", accept:"Accept request",
    acceptTitle:"Accept this request?", acceptBody:"Accept the request for processing and review its items and terms.",
    verified:"Customer confirmed in Telegram", unverified:"Awaiting customer confirmation in Telegram",
    receiptRemove:"Require prepayment again",
    receiptAssignBody:"Amount due for all pending lines in this request. The customer will see that payment is due on receipt.",
    receiptRemoveBody:"The customer will see that payment must be arranged before purchase.",
    recordTitle:"Record the payment received?", recordBody:"Confirm the displayed amount was received for the lines in this request.",
    recordReceipt:"Record payment on receipt", receiptWait:"Record payment when all pending lines in this request are handed over.",
    deliveryAfterPayment:"Record the payment received before confirming delivery.",
    paymentWait:"Accept the request or wait for customer confirmation in Telegram first.",
    pendingAmount:"Amount due", back:"Cancel", positions:"Lines", actionFailed:"The change was not saved. Check the latest details and try again.",
  },
});

type OperatorDecision =
  | { kind:"accept"; orderId:string; requestId:string; batchId:string }
  | { kind:"record"|"receipt"|"prepay"; orderId:string; batchId:string; amount:number; lines:number; onReceipt:boolean };

const testOrderCopy = /*@__PURE__*/withCyrillic({
  ru: {
    remove: "Удалить тестовый заказ",
    title: "Удалить тестовый заказ?",
    description: (count: number) => `Все позиции заявки (${count}) исчезнут из списка заказов. Подтвердите, что это ваш тестовый заказ без реальной оплаты или выкупа.`,
    archive: "Удалённые заказы",
    hint: "Отсюда можно вернуть все позиции заявки в очередь и в кабинет покупателя.",
    empty: "Удалённых заказов пока нет.",
    restore: "Восстановить",
    removed: "Заказ удалён из очереди.",
    restored: "Заказ возвращён в очередь.",
    refresh: "Список заказов обновлён. Проверьте данные и повторите действие.",
    error: "Не удалось подтвердить изменение. Проверьте список заказов перед повтором.",
  },
  uz: {
    remove: "Sinov buyurtmasini o‘chirish",
    title: "Sinov buyurtmasini o‘chirasizmi?",
    description: (count: number) => `Bu arizadagi ${count} ta pozitsiya buyurtmalar ro‘yxatidan olib tashlanadi. Bu haqiqiy to‘lov yoki xaridsiz o‘zingizning sinov buyurtmangiz ekanini tasdiqlang.`,
    archive: "O‘chirilgan buyurtmalar",
    hint: "Bu yerdan arizadagi barcha pozitsiyalarni navbatga va xaridor kabinetiga qaytarish mumkin.",
    empty: "Hozircha o‘chirilgan buyurtmalar yo‘q.",
    restore: "Tiklash",
    removed: "Buyurtma navbatdan olib tashlandi.",
    restored: "Buyurtma navbatga qaytarildi.",
    refresh: "Sinov buyurtmalari ro‘yxati yangilandi. Ma’lumotlarni tekshirib, amalni takrorlang.",
    error: "O‘zgarishni tasdiqlab bo‘lmadi. Qayta urinishdan oldin sinov buyurtmalari ro‘yxatini tekshiring.",
  },
  en: {
    remove: "Delete test order",
    title: "Delete this test order?",
    description: (count: number) => `This request’s ${count} ${count === 1 ? "line" : "lines"} will be removed from the order list. Confirm this is your own test order with no real payment or purchase.`,
    archive: "Deleted orders",
    hint: "You can restore all lines in a request to the queue and the customer’s account from here.",
    empty: "No deleted orders yet.",
    restore: "Restore",
    removed: "Order removed from the queue.",
    restored: "Order restored to the queue.",
    refresh: "The test order list was refreshed. Check the details and try again.",
    error: "Could not confirm the change. Check the test order list before trying again.",
  },
});

/** The operator's two tools for an order the customer asked to drop (10.12.2026): cancel it (any money goes back as for a
 *  customer cancellation, the customer is told) or, for a request nobody paid, remove it like a test (restorable). */
const staffOrderCopy = /*@__PURE__*/withCyrillic({
  ru: {
    cancel: "Отменить заказ",
    cancelTitle: "Отменить заказ?",
    cancelBody: "Покупатель увидит отмену в кабинете. Оплату, отмеченную вручную, администратор проверит для возврата. Остальные внесённые средства вернутся на внутренний баланс Atlas.",
    reason: "Причина для покупателя (необязательно)",
    reasonPlaceholder: "Например: передумал, нашёл дешевле",
    cancelled: "Заказ отменён, покупатель уведомлён.",
    remove: "Удалить заказ",
    removeTitle: "Удалить заказ без оплаты?",
    removeBody: (count: number) => `Заявка (позиций: ${count}) исчезнет из очереди и из кабинета покупателя, уведомления не будет. Вернуть её можно в «Удалённые заказы». Если покупатель платил, используйте «Отменить заказ».`,
    back: "Назад",
    recipient: "Получатель",
  },
  uz: {
    cancel: "Buyurtmani bekor qilish",
    cancelTitle: "Buyurtma bekor qilinsinmi?",
    cancelBody: "Buyurtma navbatdan chiqadi, xaridor xabar oladi. Agar u to‘lagan bo‘lsa, summa Atlas ichki balansiga qaytadi; qo‘lda belgilangan to‘lov qaytarish tekshiruviga o‘tadi.",
    reason: "Xaridor uchun sabab (ixtiyoriy)",
    reasonPlaceholder: "Masalan: fikridan qaytdi, arzonroq topdi",
    cancelled: "Buyurtma bekor qilindi, xaridorga xabar berildi.",
    remove: "Navbatdan o‘chirish",
    removeTitle: "To‘lovsiz buyurtma o‘chirilsinmi?",
    removeBody: (count: number) => `Ariza (pozitsiyalar: ${count}) navbatdan va xaridor kabinetidan yo‘qoladi, xabar yuborilmaydi. Uni «O‘chirilgan buyurtmalar»dan qaytarish mumkin. Xaridor to‘lagan bo‘lsa, «Buyurtmani bekor qilish»dan foydalaning.`,
    back: "Orqaga",
    recipient: "Qabul qiluvchi",
  },
  en: {
    cancel: "Cancel order",
    cancelTitle: "Cancel this order?",
    cancelBody: "The order leaves the queue and the customer is notified. Anything they paid goes back to the Atlas internal balance; a payment recorded by hand goes to refund review.",
    reason: "Reason for the customer (optional)",
    reasonPlaceholder: "For example: changed their mind, found it cheaper",
    cancelled: "Order cancelled, the customer was notified.",
    remove: "Remove from queue",
    removeTitle: "Remove this unpaid order?",
    removeBody: (count: number) => `The request (${count} ${count === 1 ? "line" : "lines"}) disappears from the queue and the customer’s account, with no notice. You can restore it from “Deleted orders”. If the customer paid, use “Cancel order”.`,
    back: "Back",
    recipient: "Recipient",
  },
});
const deletionCopy = withCyrillic({
  ru:{purge:"Удалить навсегда",title:"Удалить заявку навсегда?",body:"Восстановить перечисленные позиции будет невозможно. Запись о действии останется в журнале.",done:"Заявка удалена навсегда.",failed:"Не удалось удалить заявку. Проверьте её состояние и учёт платежей.",all:"Отменить все позиции заявки",single:"Будет отменена только выбранная позиция."},
  uz:{purge:"Butunlay o‘chirish",title:"Ariza butunlay o‘chirilsinmi?",body:"Quyidagi pozitsiyalarni tiklab bo‘lmaydi. Amal jurnalda qoladi.",done:"Ariza butunlay o‘chirildi.",failed:"O‘chirish amalga oshmadi. Ariza va to‘lovlarni tekshiring.",all:"Arizaning barcha pozitsiyalarini bekor qilish",single:"Faqat tanlangan pozitsiya bekor qilinadi."},
  en:{purge:"Delete permanently",title:"Permanently delete this request?",body:"The items below cannot be restored. The action stays in the audit log.",done:"Request permanently deleted.",failed:"Could not delete this request. Check its status and payments.",all:"Cancel all items in the request",single:"Only this item will be cancelled."},
});
type CancellationTarget = { id:string; name:string; batchSize:number };
type TestOrderArchive = {
  revision: number;
  eligible: Record<string, number>;
  archived: { id: string; accountId?: string; own?: boolean; canPurge?: boolean; archivedAt: number; orders: { id: string; name: string; recipient?: string }[] }[];
};
type TestOrderChange = { kind: "archive"; orderId: string; revision: number; confirm: true; accountId?: string }
  | { kind: "purge"; id:string; orderId:string; accountId:string; confirm:true }
  | { kind: "restore"; id: string; revision: number; accountId?: string };

function linkedOrderId() {
  try { return decodeURIComponent(window.location.hash.slice(1)); } catch { return ""; }
}

export function OrdersView({ operations }: { operations: boolean }) {
  const { state, pricing, ready, status, error, act, user, refresh } = useMarket();
  const canReadOperations = hasPermission(user, "operations.read");
  const archiveOwner = operations && canReadOperations && user?.operator ? user.email : null;
  const [expanded,setExpanded]=useState<string[]>([]);
  const [archiveSnapshot, setArchiveSnapshot] = useState<{ owner: string; data: TestOrderArchive } | null>(null);
  const [testOrderToRemove, setTestOrderToRemove] = useState<{ id: string; count: number; revision: number; accountId?: string } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<CancellationTarget | null>(null);
  const [purgeTarget,setPurgeTarget]=useState<TestOrderArchive["archived"][number]|null>(null);
  const [cancelAll,setCancelAll]=useState(false);
  const [cancelReason, setCancelReason] = useState("");
  // The dialogs keep their last subject while they fade out, so the closing frame does not switch to the other text.
  const [shownRemoval, setShownRemoval] = useState<{ id: string; count: number; revision: number; accountId?: string } | null>(null);
  const removal = testOrderToRemove ?? shownRemoval;
  const askRemoval = (value: { id: string; count: number; revision: number; accountId?: string }) => { setShownRemoval(value); setTestOrderToRemove(value); };
  const [shownCancel, setShownCancel] = useState<CancellationTarget | null>(null);
  const cancelSubject = cancelTarget ?? shownCancel;
  const askCancel = (value: CancellationTarget) => { setCancelAll(false); setShownCancel(value); setCancelTarget(value); };
  const archive = archiveSnapshot?.owner === archiveOwner ? archiveSnapshot?.data : undefined;
  const archivedOrderIds = useMemo(() => new Set(archive?.archived.flatMap(entry => entry.orders.map(order => order.id))), [archive]);
  const archiveRead = useRef(0);
  const archiveTrigger = useRef<HTMLButtonElement | null>(null);
  const archiveSummary = useRef<HTMLElement | null>(null);
  // Phone: an order the operator opens brings its next move (the action bar) into view once the body renders; the bar's
  // scroll-margin (operator-mobile.css) keeps it clear of the header and the bottom navigation. "nearest" leaves a bar
  // that is already in view alone; the page's own scroll-behavior makes it instant under reduced motion. Two frames later:
  // a smooth scroll started in the frame that opens the order is held to the page's old, shorter height.
  const revealActionOf = useRef<string | null>(null);
  useEffect(() => {
    const id = revealActionOf.current;
    revealActionOf.current = null;
    if (!id || !window.matchMedia("(max-width: 600px)").matches) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => document.getElementById(id)?.querySelector(".ops-order-desk-tabs")?.scrollIntoView({ block: "nearest" }));
    });
    return () => cancelAnimationFrame(frame);
  }, [expanded]);
  const [tab, setTab] = useState(operations ? "active" : "all"),
    [query, setQuery] = useState(""),
    [warehouse, setWarehouse] = useState<string | null>(null),
    [trackingOrderId, setTrackingOrderId] = useState<string | null>(null),
    [weighWithout, setWeighWithout] = useState(false),
    [storeShippingOrder, setStoreShippingOrder] = useState<string | null>(null),
    [customsOrder, setCustomsOrder] = useState<string | null>(null),
    [actualCustoms, setActualCustoms] = useState("0"),
    [actualStoreShipping, setActualStoreShipping] = useState("10"),
    [dims, setDims] = useState(["1.8", "30", "20", "15"]),
    [confirmation, setConfirmation] = useState<OrderConfirmation | null>(null),
    [operatorDecision, setOperatorDecision] = useState<OperatorDecision | null>(null),
    [operatorDecisionError, setOperatorDecisionError] = useState(""),
    [busy, setBusy] = useState(false),
    // Photos load per line: one line loading does not lock the others (operators keep the shared lock).
    [photoLoading, setPhotoLoading] = useState<string[]>([]),
    [opsAccounts, setOpsAccounts] = useState<OperationsAccount[]>([]),
    [opsReady, setOpsReady] = useState(false),
    [opsRefreshing, setOpsRefreshing] = useState(false),
    [opsError, setOpsError] = useState<string | null>(null),
    // The operator queue comes in pages (GET /api/operations?queue=1): ids of the listed orders, server counts.
    [opsPage, setOpsPage] = useState<string[]>([]),
    [opsCounts, setOpsCounts] = useState<OperatorQueueCounts | null>(null),
    [opsCursor, setOpsCursor] = useState<string | null>(null),
    [opsTotal, setOpsTotal] = useState(0),
    [opsQuery, setOpsQuery] = useState(""),
    [opsStage, setOpsStage] = useState(""),
    [opsTask, setOpsTask] = useState<OperatorQueueTask | "">(""),
    [opsSort, setOpsSort] = useState<"newest" | "oldest">("newest"),
    [opsLoadedFilter, setOpsLoadedFilter] = useState(""),
    [opsRefreshVersion, setOpsRefreshVersion] = useState(0);
  const queueRequest = useRef(0);
  const orderWrite = useRef(false);
  const revealRequested = useRef(new Set<string>());
  // Following an order link selects its tab; an explicit filter change leaves that linked selection.
  const clearOrderLink = useCallback(() => {
    if (window.location.hash) {
      revealRequested.current.clear();
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }, []);
  const refreshTestOrders = useCallback(async (signal?: AbortSignal) => {
    if (!archiveOwner) return false;
    const request = ++archiveRead.current;
    try {
      const response = await fetch("/api/operations/test-orders", { cache: "no-store", signal });
      if (signal?.aborted || request !== archiveRead.current) return false;
      if (response.status === 401 || response.status === 403) setArchiveSnapshot(null);
      if (!response.ok) return false;
      const data = await response.json() as TestOrderArchive;
      if (signal?.aborted || request !== archiveRead.current) return false;
      setArchiveSnapshot({ owner: archiveOwner, data });
      return true;
    } catch { return false; }
  }, [archiveOwner]);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void refreshTestOrders(controller.signal);
    });
    return () => controller.abort();
  }, [refreshTestOrders]);
  // Search runs on the server too; wait for a pause in typing.
  useEffect(() => {
    if (!operations) return;
    const timer = setTimeout(() => setOpsQuery(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [operations, query]);
  useEffect(() => {
    if (!ready) return;
    const reveal = () => {
      const id = linkedOrderId();
      if (archivedOrderIds.has(id)) {
        clearOrderLink();
        queueMicrotask(() => {
          setQuery(current => current === id ? "" : current);
          setOpsQuery(current => current === id ? "" : current);
          setExpanded(current => current.filter(orderId => orderId !== id));
        });
        return;
      }
      const row = document.getElementById(id);
      // data-linked: the opened order glows once (app/motion.css); :target does not match rows rendered after the load.
      // A line with nothing of its own to decide, in a checkout that waits for its payment (a link from the account or the
      // panel "Завершите оплату"): show the checkout's one pay card above it, not the line with the card scrolled away.
      // A line of a store parcel with several lines is a plain row: it opens the parcel's one details panel below it.
      const panel = row instanceof HTMLElement && row.dataset.parcel ? document.getElementById(row.dataset.parcel) : row;
      if (row instanceof HTMLElement && panel instanceof HTMLDetailsElement) { panel.open = true; const pay = !operations && !('action' in panel.dataset) ? row.closest('.order-group')?.querySelector('.og-pay') : null; (pay ?? row).scrollIntoView({block:'start'}); if (!('linked' in row.dataset)) row.dataset.linked = ''; }
      else { const order=(operations?opsAccounts.flatMap(profile=>profile.state.orders):state.orders).find(item=>item.id===id);
        // A linked order not loaded yet: fetch it alone, then the branch below finds it and searches its tab for it.
        if(!order&&operations&&opsReady&&id&&!revealRequested.current.has(id)){revealRequested.current.add(id);void fetch(`/api/operations?queue=1&order=${encodeURIComponent(id)}`,{cache:"no-store"}).then(response=>response.ok?response.json() as Promise<Partial<OperatorQueueResponse>>:null).then(data=>{if(data?.accounts?.length)setOpsAccounts(current=>mergeQueueAccounts(current,data.accounts!))}).catch(()=>{});}
        if(order)queueMicrotask(()=>{setQuery(operations?order.id:'');const hasCredit=operations&&opsAccounts.some(profile=>profile.state.entries.some(entry=>entry.orderId===order.id&&entry.credit==='customer-credit'&&entry.amount>0));if(operations){setOpsStage("");setOpsTask("");setTab((order.cancelled||order.payment?.status==='refunded'||hasCredit)?'refunds':order.cancelled||order.status===5?'done':'active');return}
          // Customers: the tab of the whole checkout the order belongs to, with every recipient shown.
          setTab(groupOrders(state.orders).find(group=>group.orders.some(item=>item.id===order.id))?.tab??'active')}); }
    };
    reveal(); window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, [ready, tab, query, opsReady, state.orders, operations, opsAccounts, archivedOrderIds, clearOrderLink]);
  const queueTab = tab==="all" || (operatorQueueTabs as readonly string[]).includes(tab) ? tab : "active";
  const opsFilterKey = JSON.stringify([queueTab, opsQuery, opsStage, opsTask, opsSort]);
  const opsFilterCurrent = opsLoadedFilter === opsFilterKey && query.trim() === opsQuery;
  const queueUrl = useCallback((extra: Record<string, string> = {}) => `/api/operations?${new URLSearchParams({
    queue: "1", tab: queueTab, sort: opsSort,
    ...(opsQuery ? { q: opsQuery } : {}), ...(opsStage ? { stage: opsStage } : {}),
    ...(opsTask ? { task: opsTask } : {}), ...extra,
  })}`, [queueTab, opsQuery, opsStage, opsTask, opsSort]);
  const fetchQueue = useCallback(async (extra: Record<string, string> = {}) => {
    const response = await fetch(queueUrl(extra), { cache: "no-store" });
    const data = (await response.json().catch(() => ({}))) as Partial<OperatorQueueResponse> & { error?: string };
    if (!response.ok || !data.accounts || !data.orderIds || !data.counts)
      throw Error(data.error ?? "Не удалось загрузить очередь.");
    return data as OperatorQueueResponse;
  }, [queueUrl]);
  const refreshOperations = useCallback(async () => {
    if (!operations || !canReadOperations) return;
    const request = ++queueRequest.current;
    setOpsRefreshing(true);
    try {
      const data = await fetchQueue();
      if(request!==queueRequest.current)return;
      setOpsAccounts(data.accounts);
      setOpsPage(data.orderIds);
      setOpsCounts(data.counts);
      setOpsCursor(data.nextCursor);
      setOpsTotal(data.total);
      setOpsLoadedFilter(opsFilterKey);
      setOpsError(null);
      setOpsReady(true);
    } catch (nextError) {
      if(request===queueRequest.current)setOpsError((nextError as Error).message);
    } finally {
      if(request===queueRequest.current)setOpsRefreshing(false);
    }
  }, [operations, canReadOperations, fetchQueue, opsFilterKey]);
  async function loadMoreOperations() {
    if (!opsCursor || opsRefreshing || !opsFilterCurrent) return;
    const request = ++queueRequest.current;
    setOpsRefreshing(true);
    try {
      const data = await fetchQueue({ cursor: opsCursor });
      if(request!==queueRequest.current)return;
      setOpsAccounts((current) => mergeQueueAccounts(current, data.accounts));
      setOpsPage((current) => [...current, ...data.orderIds.filter((id) => !current.includes(id))]);
      setOpsCounts(data.counts);
      setOpsCursor(data.nextCursor);
      setOpsTotal(data.total);
    } catch (nextError) {
      if(request===queueRequest.current)toast.error((nextError as Error).message);
    } finally {
      if(request===queueRequest.current)setOpsRefreshing(false);
    }
  }
  // After an action the tab counts move; they come without any order data.
  const refreshCounts = useCallback(async () => {
    try {
      const response = await fetch("/api/operations?queue=counts", { cache: "no-store" });
      const data = (await response.json()) as { counts?: OperatorQueueCounts };
      if (response.ok && data.counts) setOpsCounts(data.counts);
    } catch {}
  }, []);
  useEffect(() => {
    queueMicrotask(() => void refreshOperations());
  }, [refreshOperations, opsRefreshVersion]);
  const indexedOrders = useMemo(() => {
    const byId = new Map<string, { order: Order; account: OperationsAccount }>();
    for (const account of opsAccounts) {
      for (const order of account.state.orders) byId.set(order.id, { order, account });
    }
    return byId;
  }, [opsAccounts]);
  const orders = operations ? Array.from(indexedOrders.values(), ({ order }) => order) : state.orders;
  const orderAccount = useMemo(() => new Map(Array.from(indexedOrders, ([id, { account }]) => [id, account])), [indexedOrders]);
  // Operators see the loaded page in server order; siblings of a store parcel are loaded but not listed.
  const listed = operations
    ? opsPage.flatMap((id) => !archivedOrderIds.has(id) ? indexedOrders.get(id)?.order ?? [] : [])
    : orders;
  const queueEmpty = operations
    ? !opsCounts || opsCounts.active + opsCounts.attention + opsCounts.done + opsCounts.refunds === 0
    : !orders.length;
  const viewReady = operations ? opsReady : ready;
  const viewError = operations ? opsError : error;
  const locale = state.communication.language as Locale;
  // Soum sums in the screen language ("сум" / "so‘m" / "UZS"), as on the customer pages.
  const money = (amount: number) => formatSum(amount, locale);
  const desk=pickLocale(orderDeskCopy,locale);
  const ops=operationsCopy[locale];
  const testCopy = testOrderCopy[locale];
  const staffCopy = staffOrderCopy[locale];
  const deletion = deletionCopy[locale];
  const ow = {...customerOrderCopy[locale],...customerOrderDisclosureCopy[locale],emptyDescription:customerOrderEmptyCopy[locale]};
  const displayStatuses = localizedParcelStages(locale);
  const wc=pickLocale({ru:{customerOver:"ВАШИ ПОКУПКИ В ПУТИ",customerTitle:"От магазина до вашей двери.",customerIntro:"Статусы, расчёты и история каждого заказа.",operatorOver:"РАБОЧЕЕ МЕСТО ОПЕРАТОРА",operatorTitle:"Всё готово к следующему шагу.",operatorIntro:"Выкупайте, принимайте на склад и согласовывайте исключения.",customerView:"Вид покупателя",operatorView:"Открыть обработку",active:"В работе",attention:"Нужно решение",done:"Завершённые",searchCustomer:"Номер или товар",searchOperator:"Номер, товар или покупатель"},uz:{customerOver:"BUYURTMALARINGIZ YO‘LDA",customerTitle:"Do‘kondan eshigingizgacha.",customerIntro:"Har bir buyurtmaning holati, hisobi va tarixi.",operatorOver:"OPERATOR ISH JOYI",operatorTitle:"Keyingi qadam uchun hammasi tayyor.",operatorIntro:"Xaridni, ombor qabulini va istisnolarni boshqaring.",customerView:"Mijoz ko‘rinishi",operatorView:"Qayta ishlashni ochish",active:"Jarayonda",attention:"Qaror kerak",done:"Yakunlangan",searchCustomer:"Raqam yoki tovar",searchOperator:"Raqam, tovar yoki mijoz"},en:{customerOver:"YOUR PURCHASES IN TRANSIT",customerTitle:"From the store to your door.",customerIntro:"Status, calculation and history for every order.",operatorOver:"OPERATOR WORKSPACE",operatorTitle:"Everything is ready for the next step.",operatorIntro:"Manage purchase, warehouse intake and exceptions.",customerView:"Customer view",operatorView:"Open processing",active:"In progress",attention:"Decision needed",done:"Completed",searchCustomer:"Order number or item",searchOperator:"Order number, item or customer"}}, state.communication.language);
  const refundTabLabel=pickLocale({ru:"Возвраты и отмены",uz:"Qaytarishlar va bekor qilinganlar",en:"Refunds and cancellations"}, locale);
  // The tab itself says it short (it fits the phone row in every language); the full name is its title and the screen-reader filter line.
  const refundTabShort=pickLocale({ru:"Возвраты",uz:"Qaytarishlar",en:"Refunds"}, locale);
  const refundStatusLabel=pickLocale({ru:"Отметка возврата в Atlas",uz:"Atlasdagi qaytarish belgisi",en:"Refund marker in Atlas"}, locale);
  const refundQueueCopy=pickLocale({ru:"Здесь отменённые заказы и заказы с отметкой о возврате. Сумма ниже — проводки Atlas, зачисленные во внутренний баланс покупателя по этому заказу; перевод на карту, в банк или кошелёк не выполняется.",uz:"Bu yerda bekor qilingan buyurtmalar va qaytarish belgisi bor buyurtmalar ko‘rsatiladi. Quyidagi summa — shu buyurtma bo‘yicha xaridorning Atlas ichki balansiga yozilgan hisob; karta, bank yoki hamyonga pul o‘tkazilmaydi.",en:"This queue includes cancelled orders and orders marked refunded. The amount shown is Atlas ledger entries credited to the customer’s internal balance for this order; no card, bank, or wallet transfer is made."}, locale);
  const receiving = orders.find((o) => o.id === warehouse);
  const trackingOrder = orders.find((o) => o.id === trackingOrderId && !o.cancelled);
  const canSetTracking = hasPermission(user, "operations.act");
  const canAdvance = Boolean(user?.operator || user?.role === "procurement" && canSetTracking);
  const canManageOrderPayment = hasPermission(user, "finance.write");
  const receipt = receiptPaymentCopy[locale];
  const operatorCopy = operatorOrderCopy[locale];
  const confirmingCustoms = orders.find((o) => o.id === customsOrder && canConfirmCustomsDuty(o));
  const confirmingStoreShipping = orders.find(
    (o) => o.id === storeShippingOrder,
  );
  const active = listed.filter((o) => !o.cancelled && o.status < 5),
    need = listed.filter((order) => orderNeedsOperatorAttention(order) || (!operations && !order.cancelled && order.payment?.status === "pending")),
    done = listed.filter((o) => (o.cancelled || o.status === 5) && (!o.issueCase || o.issueCase.status === "resolved") && !(o.claims ?? []).some((claim) => claim.status === "submitted")),
    refunds = operations ? listed.filter((o) => o.cancelled || o.payment?.status === "refunded" || atlasCreditForOrder(orderAccount.get(o.id), o.id) > 0) : [];
  // Customers who order for several people can narrow the list to one recipient.
  // The allowance an order counts against: paid orders of that person in the month of import.
  const currentMonth = monthOf(new Date().getTime());
  const allowanceFor = (order: Order) => !order.cancelled && countsTowardAllowance(order) && allowanceMonth(order) === currentMonth ? monthlyUsedFor(state, orderPerson(state, order), pricing.fx) : undefined;
  // Recipients of placed orders whose passport is not linked yet: the declaration needs it.
  const identityList = state.identityProfiles ?? (state.identityProfile ? [state.identityProfile] : []);
  // "Отметить: Таможня · 2 заказа": the orders of the buyer's parcel the mark moves together (domain.ts transitParcelOrders).
  const transitCount = (o: Order) => { const n = transitParcelOrders({ orders: orderAccount.get(o.id)?.state.orders ?? orders }, o).length; return n > 1 ? transitWords[locale].orders(n) : ""; };
  const passportMissing = operations ? [] : [...new Map(orders
    .filter(order => !order.cancelled && order.status < 5 && !order.identity && order.deliveryProfileId && !identityList.some(profile => profile.recipientProfileId === order.deliveryProfileId))
    .map(order => [order.deliveryProfileId!, state.deliveryProfiles.find(profile => profile.id === order.deliveryProfileId)] as const)).entries()]
    .filter((entry): entry is [string, NonNullable<typeof entry[1]>] => Boolean(entry[1]));
  // The protected queue already matched the search, including fields not sent to the browser.
  // Repeat only the status check for in-place changes to an order before the next refresh.
  const filtered = (tab === "all" ? listed : tab === "active" ? active : tab === "attention" ? need : tab === "refunds" ? refunds : done)
    .filter((order) => !opsStage || !order.cancelled && parcelStageOf(order) === Number(opsStage));
  const customerGroups = useMemo(() => operations ? [] : groupOrders(state.orders), [operations, state.orders]);
  const activeGroupCount = customerGroups.filter((group) => group.tab === "active").length;
  const attentionGroupCount = customerGroups.filter((group) => group.tab === "attention").length;
  // Search matches a line but keeps its entire checkout together. Filters show counts within that search.
  const matchingGroups = !operations && query.trim()
    ? customerGroups.filter((group) => group.orders.some((order) => queueMatches(queueSearchFields(order), query)))
    : customerGroups;
  const groupTabs = {
    active: matchingGroups.filter((group) => group.tab === "active"),
    attention: matchingGroups.filter((group) => group.tab === "attention"),
    done: matchingGroups.filter((group) => group.tab === "done"),
  };
  const visibleGroups = tab === "all"
    ? [...groupTabs.attention, ...matchingGroups.filter((group) => group.tab !== "attention")]
    : tab === "attention" ? groupTabs.attention : tab === "done" ? groupTabs.done : groupTabs.active;
  // A missing passport is said once per recipient, in the first visible checkout of that recipient that is already paid:
  // it is needed before dispatch, so a checkout still waiting for its payment shows one action only, the payment.
  const passportNotes = new Map<string, { id: string; name: string }[]>();
  for (const [profileId, profile] of passportMissing) {
    const host = visibleGroups.find((group) => !group.payment && group.orders.some((order) => !order.cancelled && order.status < 5 && !order.identity && order.deliveryProfileId === profileId));
    if (host) passportNotes.set(host.key, [...(passportNotes.get(host.key) ?? []), { id: profileId, name: profile.recipient }]);
  }
  const attentionLabel = operations ? wc.attention : groupCopyFor(locale).attentionTab;
  // The last checkout waiting for the customer was paid or decided: follow it to "В работе" instead of an empty tab.
  const lastAttention = useRef(attentionGroupCount);
  useEffect(() => {
    const before = lastAttention.current;
    lastAttention.current = attentionGroupCount;
    if (operations || !ready || before === 0 || attentionGroupCount > 0 || tab !== "attention") return;
    if (activeGroupCount) queueMicrotask(() => setTab((current) => current === "attention" ? "active" : current));
  }, [operations, ready, tab, activeGroupCount, attentionGroupCount]);
  // The warehouse weighs a store parcel once (parcelOrders): every order of it shares the weight and the delivery.
  // Bought orders still on the way (status 1) hold the parcel until they arrive or the operator weighs without them.
  const weighGroup = (order: Order) => {
    const owner = operations ? orderAccount.get(order.id)?.state : state;
    const parcel = owner ? parcelOrders(owner, order) : [order];
    return parcel.length > 1 && !parcel.some((item) => item.settlement) ? parcel : [order];
  };
  const weighLead = (order: Order) => weighGroup(order).find((item) => item.status === 2 && readyToWeigh(item)) ?? weighGroup(order).find((item) => item.status === 2) ?? order;
  // The operator's queue row says whose move the order waits for and how long nothing has happened to it.
  const opsStep = (order: Order, receiptPaymentReady?: boolean) =>
    operatorNextStep(order, { weighLeadId: order.status === 2 ? weighLead(order).id : undefined, receiptPaymentReady });
  const queueNow = new Date().getTime();
  const sc = opsStepCopy[locale];
  const receivingGroup = receiving ? weighGroup(receiving) : [];
  // Not ready: still on the way, or at the warehouse with an open problem or service. The operator may weigh without them.
  const receivingWaiting = receivingGroup.filter((item) => item.id !== receiving?.id && (item.status < 2 || !readyToWeigh(item)));
  const receivingParcel = weighWithout ? receivingGroup.filter((item) => !receivingWaiting.includes(item)) : receivingGroup;
  const receivingPaid = receivingParcel.reduce((sum, item) => sum + item.quote.shipping + item.quote.reserve, 0);
  let calc: ReturnType<typeof settle> | null = null;
  try {
    if (receiving)
      calc = settle(
        receivingParcel[0].quote,
        ...(dims.map(Number) as [number, number, number, number]),
      );
  } catch {}
  const calcDiff = calc ? receivingPaid - calc.shipping : 0;
  async function changeTestOrders(change: TestOrderChange) {
    if (!archiveOwner || !archive || orderWrite.current || busy) return;
    orderWrite.current = true;
    setBusy(true);
    let conflict = false;
    try {
      const response = await fetch("/api/operations/test-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      conflict = response.status === 409;
      if (!response.ok) throw Error();
      const data = await response.json() as TestOrderArchive;
      archiveRead.current++;
      setArchiveSnapshot({ owner: archiveOwner, data });
      if (change.kind === "archive") {
        const ids = new Set(data.archived.flatMap(entry => entry.orders.map(order => order.id)));
        setExpanded(current => current.filter(id => !ids.has(id)));
        toast.success(testCopy.removed);
      } else {
        archiveSummary.current?.focus();
        toast.success(change.kind==="purge"?deletion.done:testCopy.restored);
      }
      void refresh();
    } catch {
      const refreshed = await refreshTestOrders();
      toast.error(change.kind==="purge" ? deletion.failed : conflict && refreshed ? testCopy.refresh : testCopy.error);
    } finally {
      queueRequest.current++;
      setOpsRefreshVersion(version => version + 1);
      setTestOrderToRemove(null);
      setPurgeTarget(null);
      setBusy(false);
      orderWrite.current = false;
    }
  }
  async function runOrderAction(action: Action) {
    if (!operations) return act(action);
    const orderId = "id" in action ? action.id ?? "" : "";
    const profile = orderAccount.get(orderId);
    if (!profile) {
      toast.error(locale === "ru" ? "Профиль покупателя не найден. Обновите очередь." : isUzbek(locale) ? uzText(locale, "Mijoz profili topilmadi. Navbatni yangilang.") : "Customer profile not found. Refresh the queue.");
      return false;
    }
    if (orderWrite.current) return false;
    orderWrite.current = true;
    try {
      const response = await fetch("/api/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "action",
          accountId: profile.id,
          revision: profile.revision,
          action,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        account?: OperationsAccount;
        error?: string;
      };
      // The answer holds the whole document of that customer: keep only the orders already on screen.
      if (data.account)
        setOpsAccounts((current) =>
          current.map((item) =>
            item.id === data.account!.id && item.revision <= data.account!.revision
              ? {...slimQueueAccount(data.account!, new Set(item.state.orders.map((order) => order.id))),requests:item.requests,telegramByOrder:item.telegramByOrder} : item,
          ),
        );
      if (response.ok && (opsStage || opsTask || opsQuery || action.type==="operator-cancel")) setOpsRefreshVersion((version) => version + 1);
      else void refreshCounts();
      if (!response.ok) {
         toast.error(data.error ?? (locale === "ru" ? "Не удалось сохранить действие." : isUzbek(locale) ? uzText(locale, "Amalni saqlab bo‘lmadi.") : "Could not save the action."));
        if (!data.account) await refreshOperations();
        return false;
      }
      if (archive?.eligible[orderId]) void refreshTestOrders();
      return true;
    } catch {
      toast.error(locale === "ru" ? "Нет связи с сервером. Обновите очередь перед повтором." : isUzbek(locale) ? uzText(locale, "Server bilan aloqa yo‘q. Qayta urinishdan oldin navbatni yangilang.") : "The server is unreachable. Refresh the queue before retrying.");
      await refreshOperations();
      return false;
    } finally {
      orderWrite.current = false;
    }
  }
  function openOperatorDecision(decision: OperatorDecision) {
    if (busy || orderWrite.current) return;
    setOperatorDecisionError("");
    setOperatorDecision(decision);
  }
  function askBatchPayment(kind: "record"|"receipt"|"prepay", order: Order, account: OperationsAccount) {
    if (!order.batchId) return;
    const lines = account.state.orders.filter(line =>
      line.batchId === order.batchId && !line.cancelled && line.payment?.status === "pending").length;
    if (!lines) return;
    openOperatorDecision({ kind, orderId: order.id, batchId: order.batchId, lines, onReceipt:isPaymentDueOnReceipt(order),
      amount: pendingBatchPaymentAmount(account.state, order.batchId) });
  }
  async function acceptRequest(decision: Extract<OperatorDecision, {kind:"accept"}>) {
    const account = orderAccount.get(decision.orderId);
    if (!account || orderWrite.current) return false;
    orderWrite.current = true;
    try {
      const response = await fetch("/api/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind:"order-request-accept", accountId: account.id, revision: account.revision,
          orderId: decision.orderId, batchId: decision.batchId }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        request?: {id:string;batchId:string;confirmedAt:number|null;operatorConfirmedAt:number}; error?: string;
      };
      const confirmed = data.request;
      if (!response.ok || !confirmed) {
        if (response.status === 409) await refreshOperations();
        setOperatorDecisionError(data.error ?? ops.actionFailed);
        return false;
      }
      setOpsAccounts(current => current.map(profile => profile.id === account.id
        ? {...profile,requests:{...profile.requests,[confirmed.batchId]:confirmed}} : profile));
      if (opsTask === "new") setOpsRefreshVersion((version) => version + 1);
      else void refreshCounts();
      return true;
    } catch {
      setOperatorDecisionError(ops.actionFailed);
      return false;
    } finally { orderWrite.current = false; }
  }
  async function submitOperatorDecision() {
    const decision = operatorDecision;
    if (!decision || busy || orderWrite.current) return;
    setBusy(true);
    setOperatorDecisionError("");
    try {
      if (decision.kind === "accept") {
        if (!await acceptRequest(decision)) return;
        toast.success(ops.accepted);
      } else {
        const action = decision.kind === "record"
          ? {type:"manual-payment-record" as const,id:decision.orderId,batchId:decision.batchId,amount:decision.amount}
          : {type:"manual-payment-on-receipt" as const,id:decision.orderId,batchId:decision.batchId,amount:decision.amount,enabled:decision.kind==="receipt"};
        if (!await runOrderAction(action)) {
          setOperatorDecisionError(ops.actionFailed);
          return;
        }
        toast.success(decision.kind === "receipt" ? receipt.assigned : ow.statusUpdated);
      }
      setOperatorDecision(null);
    } finally {
      setBusy(false);
    }
  }
  async function loadPhoto(o: Order) {
    if (!o.product.sourceUrl || photoLoading.includes(o.id)) return;
    setPhotoLoading((ids) => [...ids, o.id]);
    if (operations) setBusy(true);
    try {
      const response = await requestImport({ url: o.product.sourceUrl }, { maxWaitMs: 60_000 });
      const data = (await response.json()) as {
        image?: string;
        error?: string;
      };
      if (!response.ok || !data.image)
         throw Error(data.error ?? (locale === "ru" ? "На странице не найдено фото." : isUzbek(locale) ? uzText(locale, "Sahifada rasm topilmadi.") : "No photo found on the page."));
      if (
        await runOrderAction({ type: "order-image", id: o.id, image: data.image })
      )
         toast.success(ow.photoUpdated);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPhotoLoading((ids) => ids.filter((id) => id !== o.id));
      if (operations) setBusy(false);
    }
  }
  async function finishReceiving() {
    if (!receiving || busy || (receivingWaiting.length && !weighWithout)) return;
    setBusy(true);
    // `without`: the bought orders of this parcel that have not arrived; the server checks they belong to it.
    const ok = await runOrderAction({
      type: "receive",
      id: receiving.id,
      dimensions: dims.map(Number) as [number, number, number, number],
      ...(weighWithout && receivingWaiting.length ? { without: receivingWaiting.map((item) => item.id) } : {}),
    } as Action);
    setBusy(false);
    if (ok) {
      setWarehouse(null);
       toast.success(locale === "ru" ? "Взвешивание и перерасчёт сохранены" : isUzbek(locale) ? uzText(locale, "Tortish va qayta hisoblash saqlandi") : "Weighing and recalculation saved");
    }
  }
  async function finishCustoms() {
    if (!confirmingCustoms || busy) return;
    setBusy(true);
    const ok = await runOrderAction({ type: "confirm-customs-duty", id: confirmingCustoms.id, actualUsd: Number(actualCustoms) });
    setBusy(false);
    if (ok) { setCustomsOrder(null); toast.success(customsWords[locale].saved); }
  }
  async function finishStoreShipping() {
    if (!confirmingStoreShipping || busy) return;
    setBusy(true);
    const ok = await runOrderAction({
      type: "confirm-store-shipping",
      id: confirmingStoreShipping.id,
      actualUsd: Number(actualStoreShipping),
    });
    setBusy(false);
    if (ok) {
      setStoreShippingOrder(null);
       toast.success(locale === "ru" ? "Доставка магазина подтверждена и пересчитана" : isUzbek(locale) ? uzText(locale, "Do‘kon yetkazib berishi tasdiqlandi va qayta hisoblandi") : "Store shipping confirmed and recalculated");
    }
  }
  if (operations && ready && !canReadOperations)
    return (
      <Empty
        title={locale === "ru" ? "Доступ только оператору" : isUzbek(locale) ? uzText(locale, "Faqat operatorlar uchun") : "Operator access only"}
        description={locale === "ru" ? "В личном кабинете доступны ваши покупки и баланс." : isUzbek(locale) ? uzText(locale, "Xaridlar va balansingiz shaxsiy kabinetda mavjud.") : "Your purchases and balance are available in your account."}
        href="/orders"
        label={locale === "ru" ? "Мои заказы" : isUzbek(locale) ? uzText(locale, "Buyurtmalarim") : "My orders"}
      />
    );
  const oc = ordersCopy[locale];
  const cartUnits = state.cart.reduce((sum, item) => sum + item.quantity, 0);
  const decisionCopy = operatorDecision?.kind === "accept" ? {title:ops.acceptTitle,body:ops.acceptBody,label:ops.accept}
    : operatorDecision?.kind === "receipt" ? {title:receipt.confirm,body:ops.receiptAssignBody,label:receipt.assign}
    : operatorDecision?.kind === "prepay" ? {title:ops.receiptRemove,body:ops.receiptRemoveBody,label:ops.receiptRemove}
    : {title:ops.recordTitle,body:ops.recordBody,label:operatorDecision?.onReceipt ? ops.recordReceipt : ow.recordPayment};
  return (
    <>
      {!operations ? <header className="orders-head">
        <div><h1>{oc.title}</h1>{orders.length > 0 && <p>{orderCount(customerGroups.length, locale)}{activeGroupCount ? ` · ${oc.active(activeGroupCount)}` : ""}</p>}</div>
        {orders.length > 0 && <label className="search-field orders-head-search">
          <Search size={18} aria-hidden="true" />
          <input type="search" aria-label={oc.search} placeholder={oc.search} maxLength={200} value={query} onChange={(event) => {
            clearOrderLink(); setQuery(event.target.value); setTab("all");
          }} />
        </label>}
        {/* A quiet way to the next purchase while checking a parcel; secondary — the pay step keeps the one primary button. */}
        {orders.length > 0 && <Link className="btn secondary orders-head-new" href="/order-by-link" title={oc.newOrder}><Plus size={18} aria-hidden="true" /><span>{oc.newOrder}</span></Link>}
        {canReadOperations && <Link className="btn secondary" href="/operations">{wc.operatorView}<ArrowUpRight size={16} aria-hidden="true" /></Link>}
      </header> : <PageHeading
        overline={
          operations ? wc.operatorOver : wc.customerOver
        }
        title={
          operations
            ? desk.title
            : wc.customerTitle
        }
        description={
          operations
            ? desk.description
            : wc.customerIntro
        }
      >
        {operations && <Link className="btn secondary" href="/admin">{desk.admin}<ArrowUpRight size={16} aria-hidden="true"/></Link>}
        {(operations || user?.operator) && (
          <Link
            className="btn secondary"
            href={operations ? "/orders" : "/operations"}
          >
            {operations ? wc.customerView : wc.operatorView}
            <ArrowUpRight size={16} />
          </Link>
        )}
      </PageHeading>}
      {(operations ? viewReady : orders.length > 0) && (
        <div className="order-controls">
          <Tabs value={tab} activationMode={operations ? "manual" : "automatic"} onValueChange={(next) => {
            clearOrderLink(); setOpsStage(""); setOpsTask(""); setTab(next);
            if (operations) setExpanded([]);
          }}>
            <TabsList className={`order-tabs${operations ? " has-refund-tab" : ""}`}>
              {!operations && <TabsTrigger value="all">{ops.allOrders} <b>{matchingGroups.length}</b></TabsTrigger>}
              <TabsTrigger value="active">
                {wc.active} <b>{operations ? opsCounts?.active ?? 0 : groupTabs.active.length}</b>
              </TabsTrigger>
              {/* The count of orders waiting on the customer is said here once, in warning colour, not again in a banner above. */}
              <TabsTrigger value="attention" className={!operations && groupTabs.attention.length > 0 ? "has-attention" : undefined}>
                {attentionLabel} <b>{operations ? opsCounts?.attention ?? 0 : groupTabs.attention.length}</b>
              </TabsTrigger>
              <TabsTrigger value="done">
                {wc.done} <b>{operations ? opsCounts?.done ?? 0 : groupTabs.done.length}</b>
              </TabsTrigger>
              {operations && <TabsTrigger value="refunds" title={refundTabLabel}>
                {refundTabShort} <b>{opsCounts?.refunds ?? 0}</b>
              </TabsTrigger>}
              {operations && <TabsTrigger value="all">{ops.allOrders}</TabsTrigger>}
            </TabsList>
              <TabsContent value={tab} className="sr-only">
               {locale === "ru" ? "Фильтр заказов: " : isUzbek(locale) ? uzText(locale, "Buyurtma filtri: ") : "Order filter: "}
               {tab === "active" ? wc.active : tab === "attention" ? attentionLabel : tab === "refunds" && operations ? refundTabLabel : tab === "all" ? ops.allOrders : wc.done}
            </TabsContent>
          </Tabs>
          {operations && <div className="ops-search-row"><label className="search-field">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              aria-label={ow.search}
              aria-describedby="ops-search-help"
              placeholder={ops.search}
              maxLength={200}
              value={query}
              onChange={(e) => { clearOrderLink(); setQuery(e.target.value); setExpanded([]); }}
            />
          </label>
          <div className="ops-queue-filters">
            {tab !== "refunds" && tab !== "done" && <>
              <label className="ops-stage-filter"><span>{ops.task}</span><select value={opsTask}
                onChange={(event) => { clearOrderLink(); setOpsTask(event.target.value as OperatorQueueTask | ""); setExpanded([]); }}>
                <option value="">{ops.allTasks}</option>
                {operatorQueueTasks.map((task) => <option key={task} value={task}>{ops.taskNames[task]}</option>)}
              </select></label>
              <label className="ops-stage-filter"><span>{desk.stage}</span><select value={opsStage}
                onChange={(event) => { clearOrderLink(); setOpsStage(event.target.value); setExpanded([]); }}>
                <option value="">{desk.all}</option>
                {displayStatuses.map((name, stage) => tab === "active" && stage === deliveredStage ? null : <option key={stage} value={String(stage)}>{name}</option>)}
              </select></label>
            </>}
            <label className="ops-stage-filter"><span>{ops.sort}</span><select value={opsSort}
              onChange={(event) => { clearOrderLink(); setOpsSort(event.target.value === "oldest" ? "oldest" : "newest"); setExpanded([]); }}>
              <option value="newest">{ops.newest}</option>
              <option value="oldest">{ops.oldest}</option>
            </select></label>
          </div>
          <button type="button" className="btn secondary order-refresh" disabled={opsRefreshing || query.trim()!==opsQuery}
            onClick={() => { void refreshOperations(); void refreshTestOrders(); }}><RefreshCw size={16} className={opsRefreshing?"spin":""} aria-hidden="true"/><span className="order-refresh-label">{locale==='ru'?(opsRefreshing?'Обновляем…':'Обновить очередь'):isUzbek(locale)?uzText(locale, (opsRefreshing?'Yangilanmoqda…':'Navbatni yangilash')):(opsRefreshing?'Refreshing…':'Refresh queue')}</span></button>
          <small id="ops-search-help">{ops.searchHint} {hasPermission(user,"support.reply")&&ops.searchTelegram}</small>
          </div>}
        </div>
      )}
      {operations && viewReady && <div className="ops-queue-result">
        <small role="status">{opsFilterCurrent && !opsRefreshing ? desk.result(Math.min(filtered.length,opsTotal),opsTotal) : ops.loading}</small>
        {viewError&&!opsRefreshing&&<p role="alert">{desk.unavailable}</p>}
      </div>}
      {operations && archive && <details className="ops-test-orders">
        <summary ref={archiveSummary}>{testCopy.archive} <span>{archive.archived.length}</span><ChevronDown size={14} aria-hidden="true" /></summary>
        {archive.archived.length ? <>
          <p className="micro">{testCopy.hint}</p>
          <ul className="ops-test-order-list">
            {archive.archived.map(entry => <li key={entry.id}>
              <div>
                <time dateTime={isoTime(entry.archivedAt)}>{formatDateTime(entry.archivedAt, locale)}</time>
                <ul>{entry.orders.map(order => <li key={order.id}><b>{order.id}</b> {order.name}{!entry.own && order.recipient ? ` · ${staffCopy.recipient}: ${order.recipient}` : ""}</li>)}</ul>
              </div>
              <button type="button" className="btn secondary" disabled={busy}
                onClick={() => void changeTestOrders({ kind: "restore", id: entry.id, revision: archive.revision, ...(entry.accountId && !entry.own ? { accountId: entry.accountId } : {}) })}>{testCopy.restore}</button>
              {entry.canPurge && entry.accountId && <button className="text-button ops-purge" type="button" disabled={busy} onClick={()=>setPurgeTarget(entry)}>{deletion.purge}</button>}
            </li>)}
          </ul>
        </> : <p className="micro">{testCopy.empty}</p>}
      </details>}
      {operations && tab === "refunds" && <p className="notice">{refundQueueCopy}</p>}
      {!viewReady ? (
        !operations && status === "guest" ? (
          <Empty title={ow.loginTitle} description={ow.loginDescription} href="/account" label={ow.loginLabel} />
        ) : !operations && status === "error" ? (
          // Not a sign-in problem: say what failed and offer the retry, not the login screen.
          <section className="basket-empty" role="alert"><span className="basket-empty-icon" aria-hidden="true"><AlertCircle size={28} /></span><h2>{groupCopyFor(locale).loadError}</h2>{viewError && <p>{viewError}</p>}
            <div className="basket-empty-actions"><button type="button" className="btn primary" onClick={() => void refresh()}><RefreshCw size={18} aria-hidden="true" />{groupCopyFor(locale).retry}</button></div>
          </section>
        ) : operations && viewError ? (
          <Empty
            title={locale === "ru" ? "Очередь пока недоступна" : isUzbek(locale) ? uzText(locale, "Navbat hozircha mavjud emas") : "Queue is unavailable"}
            description={viewError ?? (locale === "ru" ? "Повторите загрузку очереди." : isUzbek(locale) ? uzText(locale, "Navbatni qayta yuklang.") : "Reload the queue and try again.")}
            href="/operations"
            label={locale === "ru" ? "Повторить" : isUzbek(locale) ? uzText(locale, "Qayta urinish") : "Try again"}
          />
        ) : (
          <LoadingCards label={ow.loading} shape="order" />
        )
      ) : operations && !opsFilterCurrent ? (
        opsError && !opsRefreshing && query.trim()===opsQuery
          ? <Empty title={desk.unavailable} description={opsError}><button type="button" className="btn secondary" onClick={()=>void refreshOperations()}>{groupCopyFor(locale).retry}</button></Empty>
          : <LoadingCards label={ops.loading} shape="order" />
      ) : !orders.length && !operations ? (
        // No orders yet but items wait in the cart: lead to checkout first, not to another import. Same count as the header badge.
        cartUnits > 0 ? <section className="basket-empty"><span className="basket-empty-icon" aria-hidden="true"><Package size={28} /></span><h2>{ow.emptyTitle}</h2><p>{oc.cartWaiting(itemCount(cartUnits, locale))}</p>
          <div className="basket-empty-actions"><Link className="btn primary" href="/cart"><ShoppingBag size={18} aria-hidden="true" />{oc.toCart}</Link><Link className="btn secondary" href="/order-by-link">{oc.newOrder}</Link></div>
        </section>
        : <section className="basket-empty"><span className="basket-empty-icon" aria-hidden="true"><Package size={28} /></span><h2>{ow.emptyTitle}</h2><p>{ow.emptyDescription}</p>
          <div className="basket-empty-actions"><Link className="btn primary" href="/order-by-link">{oc.newOrder}<ArrowRight size={18} aria-hidden="true" /></Link><Link className="btn secondary" href="/catalog">{navCopy[locale].catalog}</Link></div>
        </section>
      ) : queueEmpty ? (
        <Empty
          title={operations ? (locale === "ru" ? "Очередь заказов пуста" : isUzbek(locale) ? uzText(locale, "Buyurtmalar navbati bo‘sh") : "The order queue is empty") : ow.emptyTitle}
          description={operations ? (locale === "ru" ? "Новых клиентских заказов пока нет." : isUzbek(locale) ? uzText(locale, "Yangi mijoz buyurtmalari yo‘q.") : "There are no new customer orders yet.") : ow.emptyDescription}
          href="/"
          label={ow.choose}
        />
      ) : !(operations ? filtered.length : visibleGroups.length) ? (
        // A calm empty tab when nothing narrows it; the filter hint only when search or a recipient filter is on.
        !operations && !query && tab === "attention" ? <Empty title={groupCopyFor(locale).emptyAttention} description="" />
        : !operations && !query && tab === "done" ? <Empty title={groupCopyFor(locale).emptyDone} description="" href="/order-by-link" label={groupCopyFor(locale).byLink} />
        : <Empty
          title={ow.filteredTitle}
          description={ow.filteredDescription}
        >{(query || operations && (opsStage || opsTask)) && <button type="button" className="btn secondary" onClick={() => {
          clearOrderLink(); setQuery("");
          if (operations) { setOpsQuery(""); setOpsStage(""); setOpsTask(""); }
          else setTab("all");
        }}>{operations ? ops.clear : dialogCopy[locale].resetSearch}</button>}</Empty>
      ) : (
        !operations ? visibleGroups.map((group) => {
          const parcel = (lines: Order[], panelId: string, showThumb: boolean, headerStage: string) => <CustomerOrderLine key={panelId} lines={lines} panelId={panelId} progress={group.stores.length > 1} siblings={group.orders} showThumb={showThumb} headerStage={headerStage} sharedDelivery={Boolean(group.delivery)} locale={locale} pricing={pricing} busy={busy} photoBusy={order => photoLoading.includes(order.id)} expanded={expanded.includes(panelId)} onToggle={open => setExpanded(ids => open ? [...new Set([...ids, panelId])] : ids.filter(id => id !== panelId))} run={runOrderAction} confirm={setConfirmation} loadPhoto={order => void loadPhoto(order)} storeCredited={order => storeShippingCredited(state.entries, order)} cancellation={order => cancellationAmounts(state, order)} />;
          // Every checkout, a single line included, reads the same: checkout → store parcel → model → variant lines.
          const pay = (paid: OrderGroup) => {
            const waiting = paid.orders.find(order => !order.cancelled && order.payment?.status === "pending" && !isPaymentDueOnReceipt(order));
            if (waiting && paid.payment) setConfirmation({ id: waiting.id, cancel: false, amount: paid.payment.amount, payment: true, batchId: paid.batchId });
          };
          const firstLive = group.orders.find(order => !order.cancelled);
          return <OrderGroupCard key={group.key} group={group} locale={locale} pricing={pricing} busy={busy} allowanceUsd={firstLive ? allowanceFor(firstLive) : undefined} passports={passportNotes.get(group.key) ?? []} parcel={parcel} onPay={pay} entries={state.entries} />;
        }) : filtered.map((o) => {
          const account = orderAccount.get(o.id);
          const group=account && o.status===0 ? testOrderGroup(account.state,o) : [];
          const liveGroup=group.filter(line=>!line.cancelled);
          const cancelable=canAdvance && o.status===0 && !o.cancelled;
          const ownTest=archive?.eligible[o.id]??0;
          const removable=archive && account && (ownTest>0 || removableRequest(account.state,group));
          const telegramName = account?.telegramByOrder?.[o.id];
          const request = o.batchId ? account?.requests?.[o.batchId] : undefined;
          const awaitingAcceptance = Boolean(request && request.operatorConfirmedAt === null && !o.cancelled && o.status < 5);
          const reviewed = Boolean(request && (request.confirmedAt !== null || request.operatorConfirmedAt !== null));
          const dueOnReceipt = isPaymentDueOnReceipt(o);
          const prepaymentPending = o.payment?.status === "pending" && !dueOnReceipt;
          const manualPending = !o.cancelled && o.manualCheckout && o.payment?.status === "pending" && Boolean(o.batchId);
          const paymentBatch = account && o.batchId && manualPending && canManageOrderPayment && reviewed
            ? {account, batchId:o.batchId} : null;
          const batchCanRecord = Boolean(account && o.batchId && manualPending && canRecordManualBatchPayment(account.state, o.batchId));
          const canRecordPayment = paymentBatch && batchCanRecord;
          const canChangeMethod = user?.operator && paymentBatch && canSetBatchPaymentOnReceipt(paymentBatch.account.state, paymentBatch.batchId, !dueOnReceipt);
          const canMove = o.status === 2 ? canSetTracking : canAdvance;
          const needsReceiptBeforeDelivery = dueOnReceipt && o.status === 4 && o.transitStage === "tashkent";
          const step = opsStep(o,batchCanRecord);
          return (
          <details className="surface order-card compact-order" key={o.id} id={o.id} open={expanded.includes(o.id)} onToggle={event=>{if(event.target!==event.currentTarget)return;const open=event.currentTarget.open;if(open)revealActionOf.current=o.id;setExpanded(ids=>open?[o.id]:ids.filter(id=>id!==o.id))}}>
            <summary className="compact-order-summary">
              <ProductImage product={o.product} decorative locale={state.communication.language} size={240} />
               <span className="compact-order-name"><small>{o.id}{account?.name ? ` · ${account.name}` : ''}</small><b>{productTitle(o.product.name, o.product.brand)}</b><span>{readableVariant(o.variant, o.product.sourceOptions)} · {o.quantity}</span>
                 {telegramName && <OrderTelegramLink username={telegramName} locale={locale}/>}
                 {o.parcel && <small className="ops-row-tracking">{ow.tracking} · {o.parcel.trackingNumber}</small>}
                 {o.delivery && <small className="ops-row-delivery"><MapPin size={14} aria-hidden="true"/><span>{o.delivery.recipient} · {deliveryAddressLine(o.delivery)}</span></small>}
                 {dueOnReceipt && step?.key!=="receiptPayment" && <small className="ops-row-receipt"><Wallet size={14} aria-hidden="true"/>{receipt.label}</small>}
                 {(() => {
                 const idle = orderIdleDays(o, queueNow);
                 // The badge already says "Ожидает оплаты": no second line for it.
                 if (!step || step.key === "payment" || awaitingAcceptance && o.status === 0 && prepaymentPending) return null;
                 const text = step.key === "weighTogether" && step.leadId
                   ? sc.together(step.leadId) : step.key === "receiptPayment" ? receipt.label : sc.steps[step.key];
                 const age = idle >= 1 ? sc.days(idle) : "";
                 return <span className={"ops-next is-" + step.kind + (step.kind === "yours" && operatorStepOverdue(step.key, idle) ? " is-overdue" : "")} title={age ? sc.idle(idle) : undefined}>{step.kind === "yours" ? <ArrowRight size={14} aria-hidden="true" /> : <Clock3 size={14} aria-hidden="true" />}<span>{[text, age].filter(Boolean).join(" · ")}</span></span>;
               })()}{operations && tab === "refunds" && <small>{atlasCreditForOrder(orderAccount.get(o.id), o.id) > 0 ? `${locale === "ru" ? "Зачислено во внутренний баланс Atlas" : isUzbek(locale) ? uzText(locale, "Atlas ichki balansiga yozildi") : "Credited to Atlas internal balance"}: ${money(atlasCreditForOrder(orderAccount.get(o.id), o.id))}` : locale === "ru" ? "Зачислений во внутренний баланс Atlas по заказу нет" : isUzbek(locale) ? uzText(locale, "Buyurtma bo‘yicha Atlas ichki balansiga yozuv yo‘q") : "No Atlas internal-balance credit recorded for this order"}</small>}</span>
               <span className={'status-badge '+(step?.kind==='waiting'?'is-waiting':'')}>{o.cancelled ? ow.cancelled : o.payment?.status==='refunded' ? refundStatusLabel : isExtra(o)||pendingChange(o) ? ow.needDecision : awaitingAcceptance&&o.status===0&&prepaymentPending ? ops.newRequest : prepaymentPending ? ow.awaitingPayment : o.status === 4 && o.pickupReadyAt !== undefined ? pickupReadyCopy[locale] : displayStatuses[parcelStageOf(o)]}</span>
              <strong>{money(orderPayable(o))}</strong><ArrowRight size={18}/>
            </summary>
            {expanded.includes(o.id)&&<div className="compact-order-body">
            <div className="order-card-head">
              <div>
                <span className="order-id-copy"><b>{o.id}</b><CopyText text={o.id} locale={locale} /></span>
                 <time dateTime={new Date(o.createdAt).toISOString()}>{formatDateTime(o.createdAt,locale)}</time>
                {o.batchId&&<span className="ops-batch-reference">{desk.checkout} {o.batchId}<CopyText text={o.batchId} locale={locale} /></span>}
                {request&&<span className="ops-batch-reference">{request.operatorConfirmedAt===null?ops.newRequest:ops.accepted} · {request.id}<CopyText text={request.id} locale={locale}/></span>}
                {request&&<small>{request.confirmedAt===null?ops.unverified:ops.verified}</small>}
                {operations && orderAccount.get(o.id) && (
                  <span className="customer-badge">
                     {ow.buyer}: {orderAccount.get(o.id)!.name}
                  </span>
                )}
              </div>
              <span
                className={
                  "status-badge " +
                  (isExtra(o) || pendingChange(o) ? "needs-action" : o.cancelled ? "cancelled" : "")
                }
              >
                {o.cancelled
                   ? ow.cancelled
                  : pendingChange(o)
                     ? ow.needDecision
                  : isExtra(o)
                     ? ow.extra
                    : o.status === 4 && o.pickupReadyAt !== undefined
                      ? pickupReadyCopy[locale]
                      : displayStatuses[parcelStageOf(o)]}
              </span>
            </div>
            {(cancelable || removable) && <div className="ops-order-drop">
              {cancelable && <button type="button" className="text-button ops-order-cancel" disabled={busy} onClick={()=>{
                setCancelReason("");
                askCancel({id:o.id,name:productTitle(o.product.name,o.product.brand),batchSize:liveGroup.every(line=>line.status===0)?liveGroup.length:1});
              }}>{staffCopy.cancel}</button>}
              {removable && <button type="button" className="text-button ops-test-order-remove" disabled={busy} onClick={event=>{
                archiveTrigger.current=event.currentTarget;
                askRemoval(ownTest ? {id:o.id,count:ownTest,revision:archive.revision} : {id:o.id,count:group.length,revision:account.revision,accountId:account.id});
              }}>{ownTest?testCopy.remove:staffCopy.remove}</button>}
            </div>}
            <Tabs defaultValue="work" className="ops-order-desk" activationMode="manual">
              <TabsList aria-label={desk.sections} className="ops-order-desk-tabs">
                <TabsTrigger value="work"><ClipboardList size={16} aria-hidden="true"/>{desk.work}</TabsTrigger>
                <TabsTrigger value="quote"><Wallet size={16} aria-hidden="true"/>{desk.quote}</TabsTrigger>
                <TabsTrigger value="contact"><MessageCircle size={16} aria-hidden="true"/>{desk.contact}</TabsTrigger>
                <TabsTrigger value="history"><FileText size={16} aria-hidden="true"/>{desk.history}</TabsTrigger>
              </TabsList>
              <TabsContent value="work" className="ops-order-panel" forceMount>
            {/* The next move first: the operator's action with its blocking reasons, right under the order head. */}
            {!o.cancelled && (o.status < 5 || canConfirmCustomsDuty(o) || canSetTracking && !o.parcel) && <div className="ops-action-bar">
              {awaitingAcceptance && canAdvance && request && o.batchId && <button type="button" className="btn primary" disabled={busy}
                onClick={()=>openOperatorDecision({kind:"accept",orderId:o.id,requestId:request.id,batchId:o.batchId!})}>
                <Check size={16} aria-hidden="true"/>{ops.accept}
              </button>}
              {o.status === 0 && !prepaymentPending && canAdvance && (
                <div className="ops-buyout">
                  <b>{sc.buyoutTitle}</b>
                  <dl className="ops-buyout-facts">
                    {o.product.sourceUrl && <div><dt>{sc.store}</dt><dd><a className="text-link" href={o.product.sourceUrl} target="_blank" rel="noopener noreferrer">{storeHost(o.product.sourceUrl)}<ArrowUpRight size={14} aria-hidden="true" /></a><CopyText text={o.product.sourceUrl} locale={locale} what="link" /></dd></div>}
                    <div><dt>{sc.variant}</dt><dd>{readableVariant(o.variant, o.product.sourceOptions)} × {o.quantity}</dd></div>
                    {o.product.sourcePrice !== undefined && o.product.sourceCurrency && <div><dt>{sc.price}</dt><dd>{storePriceText(o.product.sourcePrice, o.product.sourceCurrency, locale)} <small>{sc.each}</small></dd></div>}
                    {o.product.sourceVariantId && <div><dt>{sc.sku}</dt><dd><span className="ops-sku">{o.product.sourceVariantId}</span><CopyText text={o.product.sourceVariantId} locale={locale} what="sku" /></dd></div>}
                  </dl>
                </div>
              )}
              {canAdvance &&
                o.status === 0 &&
                awaitsStoreShipping(o) && (
                  <button
                    type="button" className="btn primary" disabled={busy}
                    onClick={() => {
                      setActualStoreShipping(
                        String(o.product.sourceShippingUsd ?? 10),
                      );
                      setStoreShippingOrder(o.id);
                    }}
                  >
                    {ow.confirmStore}
                    <ArrowRight size={16} />
                  </button>
                )}
              {canAdvance && canConfirmCustomsDuty(o) && (
                <button type="button" className="btn secondary" disabled={busy} onClick={() => { setActualCustoms(String(Math.round((o.quote.customsDuty ?? 0) / (o.quote.fx ?? pricing.fx) * 100) / 100)); setCustomsOrder(o.id); }}>
                  {customsWords[locale].confirm}
                  <ArrowRight size={16} />
                </button>
              )}
              {paymentBatch && canRecordPayment && <button type="button" className="btn secondary" disabled={busy}
                onClick={()=>askBatchPayment("record",o,paymentBatch.account)}>
                <Wallet size={16} aria-hidden="true"/>{dueOnReceipt?ops.recordReceipt:ow.recordPayment}
              </button>}
              {paymentBatch && canChangeMethod && <button type="button" className="btn secondary" disabled={busy}
                onClick={()=>askBatchPayment(dueOnReceipt?"prepay":"receipt",o,paymentBatch.account)}>
                <CreditCard size={16} aria-hidden="true"/>{dueOnReceipt?ops.receiptRemove:receipt.assign}
              </button>}
              {o.status >= 1 && canSetTracking && !o.parcel && (
                <button type="button" className={"btn " + (o.status === 3 ? "primary" : "secondary")} disabled={busy} onClick={() => setTrackingOrderId(o.id)}>
                  {operatorCopy.addTracking}<Truck size={16} aria-hidden="true" />
                </button>
              )}
              {operations && o.status === 2 && !o.cancelled && weighLead(o).id !== o.id && (
                <p className="micro">{weighWords[locale].together(weighLead(o).id)}</p>
              )}
              {canAdvance && canMarkPickupReady(o) && (
                <button type="button" className="btn secondary" disabled={busy} onClick={async () => {
                  if (busy || orderWrite.current) return;
                  setBusy(true);
                  try {
                    if (await runOrderAction({ type: "pickup-ready", id: o.id })) toast.success(pickupReadyCopy[locale]);
                  } finally { setBusy(false); }
                }}><Package size={16} aria-hidden="true" />{markPickupCopy[locale]}</button>
              )}
              {canMove &&
                o.status < 5 &&
                !(o.status === 0 && o.manualCheckout && prepaymentPending) &&
                !(o.status === 3 && !o.parcel) &&
                // A store parcel is weighed once, from its first order.
                !(o.status === 2 && weighLead(o).id !== o.id) &&
                !(
                  o.status === 0 &&
                  awaitsStoreShipping(o)
                ) && (
                <button
                  type="button" className="btn primary"
                  disabled={busy || isExtra(o) || pendingChange(o) || (o.status === 2 && !readyToWeigh(o)) || (o.status === 0 && prepaymentPending) || dutyBeforeDelivery(o) || needsReceiptBeforeDelivery}
                  onClick={async () => {
                    if (busy || orderWrite.current) return;
                    if (o.status === 2) {
                      setWarehouse(o.id);
                      setWeighWithout(false);
                      setDims([
                        String(
                          Math.max(
                            0.1,
                            Math.round(weighGroup(o).filter((item) => item.status >= 2).reduce((sum, item) => sum + item.quote.weight, 0) * 0.85 * 100) / 100,
                          ),
                        ),
                        "30",
                        "20",
                        "15",
                      ]);
                      return;
                    }
                    setBusy(true);
                    try {
                      if (await runOrderAction({
                        type: "advance",
                        id: o.id,
                        // The stage on screen (eight stages): "Таможня" and "В Ташкенте" are marks on status 4.
                        expected: parcelStageOf(o),
                      })) toast.success(ow.statusUpdated);
                    } finally { setBusy(false); }
                  }}
                >
                  {o.status === 0
                     ? ow.confirmBuyout
                    : o.status === 1
                       ? ow.receiveWarehouse
                      : o.status === 2
                         ? ow.weigh
                        : o.status === 3
                           ? ow.sendUzbekistan
                           : !o.transitStage
                             ? transitWords[locale].toCustoms + transitCount(o)
                             : o.transitStage === "customs"
                               ? transitWords[locale].toTashkent + transitCount(o)
                               : ow.confirmDelivery}
                  <ArrowRight size={16} />
                </button>
              )}
              {operations && (isExtra(o) || pendingChange(o)) && (
                <p className="micro">
                   {ow.sendAfterApproval}
                </p>
              )}
              {operations && o.status === 2 && !o.warehouseInspection && <p className="micro">{ow.saveReceivingFirst}</p>}
              {o.status === 0 && prepaymentPending && (!o.manualCheckout || reviewed) && (
                <p className="micro">{o.manualCheckout ? operatorCopy.manualPayment : ow.payFirst}</p>
              )}
              {manualPending&&canManageOrderPayment&&!reviewed&&<p className="micro">{ops.paymentWait}</p>}
              {paymentBatch&&dueOnReceipt&&!canRecordPayment&&o.status>0&&<p className="micro">{ops.receiptWait}</p>}
              {needsReceiptBeforeDelivery&&<p className="micro">{ops.deliveryAfterPayment}</p>}
              {operations && o.status === 3 && !o.parcel && (
                <p className="micro">{ow.trackingFirst}</p>
              )}
              {operations && dutyBeforeDelivery(o) && <p className="micro">{transitWords[locale].customsFirst}</p>}
            </div>}
            <OperatorDelivery order={o} locale={locale}/>
            {o.parcel && (
              <div className="settlement-box parcel-box">
                <Truck size={22} aria-hidden="true" />
                <div>
                  <h3>{o.parcel.carrier}</h3>
                  <p className="order-id-copy"><span className="ops-tracking-number">{ow.tracking} · {o.parcel.trackingNumber}</span><CopyText text={o.parcel.trackingNumber} locale={locale} what="tracking" /></p>
                  {o.parcel.warehouseCode && <p>{operatorCopy.warehouse} · {o.parcel.warehouseCode}</p>}
                  <strong>{o.parcel.events.at(-1)?.status ?? ow.parcelRegistered}</strong>
                </div>
                {canSetTracking && !o.cancelled && <button type="button" className="btn secondary" disabled={busy} onClick={() => setTrackingOrderId(o.id)}>{operatorCopy.editTracking}</button>}
              </div>
            )}
            <div className="order-product">
              <div className="order-photo">
              <ProductImage product={o.product} decorative locale={state.communication.language} size={240} />
              </div>
              <div>
                <h2>{productTitle(o.product.name, o.product.brand)}</h2>
                <p>
                  {readableVariant(o.variant, o.product.sourceOptions)} · {o.quantity} {locale === "ru" ? "шт." : isUzbek(locale) ? uzText(locale, "dona") : "pcs"} · {o.product.country ?? (locale === "ru" ? "США" : isUzbek(locale) ? uzText(locale, "AQSh") : "USA")}
                </p>
                {o.product.sourceUrl && (
                  <a
                    className="text-link"
                    href={o.product.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {ow.source}
                    <ArrowUpRight size={14} />
                  </a>
                )}
                {shownBrand(o.product.brand) && <span className="muted">{shownBrand(o.product.brand)}</span>}
                {o.product.sourceUrl && !o.product.image && (
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => loadPhoto(o)}
                  >
                     {busy ? ow.loadingPhoto : ow.loadPhoto}
                  </button>
                )}
              </div>
              <div className="order-amount">
                <strong>{money(orderPayable(o))}</strong>
                  <span>{orderPayable(o) === o.quote.total ? ow.checkoutTotal : `${ow.checkoutAt} ${money(o.quote.total)}`}</span>
              </div>
            </div>
            {!o.cancelled && (
              <ol className="order-timeline">
                {displayStatuses.map((name, i) => (
                  <li
                    key={name}
                    className={
                      i < parcelStageOf(o)
                        ? "complete"
                        : i === parcelStageOf(o)
                          ? "current"
                          : ""
                    }
                  >
                    <b>{i < parcelStageOf(o) ? <Check size={14} /> : i + 1}</b>
                    <span>{name}</span>
                  </li>
                ))}
              </ol>
            )}
            {o.payment && (
              <div className={"settlement-box payment-box " + (o.payment.status === "pending" && !o.cancelled ? "attention" : "")}>
                <CreditCard size={22} />
                <div>
                   <h3>{dueOnReceipt ? receipt.label : o.payment.status === "pending" ? (o.cancelled ? ow.cancelled : ow.paymentWaiting) : o.payment.status === "paid" ? ow.paymentPaid : ow.paymentRefunded}</h3>
                   <p>{ow.paymentLine} {o.payment.id} · {money(o.payment.amount)}.</p>
                   <strong>{dueOnReceipt ? receipt.pending : o.manualCheckout ? launchCopy[locale].payment : o.payment.status === "pending" ? ow.noCharge : ow.providerPassed}</strong>
                   {!operations&&managerChecks(o)&&<div className="payment-reserve-hint"><Clock3 size={16}/><div><b>{ow.managerChecking}</b><p>{storeReserveText([o], locale)}</p><small>{locale==='ru'?'Резерв — часть предварительного расчёта, это не отметка об оплате.':isUzbek(locale)?uzText(locale, 'Zaxira dastlabki hisobning bir qismi, bu to‘lov qaydi emas.'):'This reserve is part of the preliminary total, not a payment status.'}</small></div></div>}
                </div>
                {!operations && !o.manualCheckout && !o.cancelled && o.payment.status === "pending" && (
                  <button className="btn primary" onClick={() => setConfirmation({ id: o.id, cancel: false, amount: o.payment!.amount, payment: true })}>
                     {ow.recordPayment} <ArrowRight size={16} />
                  </button>
                )}
              </div>
            )}
            {/* The customer's comment and the customs estimate they saw: for Atlas only, never sent to the store. */}
            {o.note && <div className="settlement-box"><MessageSquareText size={22} /><div><h3>{calcCopy[locale].blocks.comment}</h3><p>{o.note}</p></div></div>}
            {o.customs && <div className="settlement-box"><Scale size={22} /><div><h3>{calcCopy[locale].customs.title} · {o.customs.month}</h3><p>{calcCopy[locale].customs.limitShort}: ${o.customs.allowanceUsd} · {calcCopy[locale].customs.atlasShort}: ${o.customs.atlasUsedUsd}{o.customs.outsideUnknown ? ` · ${calcCopy[locale].customs.outsideUnknown}` : o.customs.outsideUsedUsd !== undefined ? ` · ${calcCopy[locale].customs.outsideShort}: $${o.customs.outsideUsedUsd}` : ""}</p><p>{calcCopy[locale].customs.dutiable}: <b>${o.customs.dutiableUsd}</b> · {calcCopy[locale].customs.estimate} ≈ ${o.customs.estimateUsd}{o.customs.helpRequested ? ` · ${calcCopy[locale].customs.help}: $${o.customs.helpFeeUsd ?? 0}` : ""}</p></div></div>}
            {o.quote.storeShippingHold !== undefined && o.quote.storeShippingHold > 0 && !o.storeShippingSettlement && <div className="settlement-box"><Wallet size={22} /><div><h3>{calcCopy[locale].hold}</h3><p>{money(o.quote.storeShippingHold)} — {calcCopy[locale].holdNote}</p></div></div>}
            {o.warehouseInspection && (
              <div className={"settlement-box warehouse-box " + (o.warehouseInspection.condition === "ok" ? "" : "attention")}>
                 <Package size={22}/><div><h3>{o.warehouseInspection.condition === "ok" ? ow.warehouseDone : ow.warehouseProblem}</h3><p>{ow.received}: {o.warehouseInspection.quantityReceived} {locale === "ru" ? "шт." : isUzbek(locale) ? uzText(locale, "dona") : "pcs"}{o.warehouseInspection.packageGroup ? ` · ${locale === "ru" ? "группа" : isUzbek(locale) ? uzText(locale, "guruh") : "group"} ${o.warehouseInspection.packageGroup}` : ""}</p><strong>{o.warehouseInspection.services.length ? `${locale === "ru" ? "Отметки приёмки" : isUzbek(locale) ? uzText(locale, "Qabul belgilari") : "Intake tags"}: ${o.warehouseInspection.services.map((tag) => ({ photo: locale === "ru" ? "Фото" : isUzbek(locale) ? uzText(locale, "Foto") : "Photo requested at intake", repack: locale === "ru" ? "Переупаковка" : isUzbek(locale) ? uzText(locale, "Qayta qadoqlash") : "Repacking noted", consolidate: locale === "ru" ? "Объединение" : isUzbek(locale) ? uzText(locale, "Birlashtirish") : "Consolidation noted", split: locale === "ru" ? "Разделение" : isUzbek(locale) ? uzText(locale, "Bo‘lish") : "Split shipment noted", fragile: locale === "ru" ? "Хрупкий груз" : isUzbek(locale) ? uzText(locale, "Mo‘rt yuk") : "Fragile handling noted" }[tag])).join(", ")}` : ow.noOperations}</strong>{o.warehouseInspection.services.length > 0 && <small className="micro">{locale === "ru" ? "Это отметки осмотра, не подтверждение выполненной или платной услуги." : isUzbek(locale) ? uzText(locale, "Bu ko‘rik belgilari, bajarilgan yoki pullik xizmat tasdig‘i emas.") : "These are inspection notes, not proof of a completed or paid service."}</small>}{o.warehouseInspection.notes && <p>{o.warehouseInspection.notes}</p>}</div>
              </div>
            )}
            {!operations && <CustomerWarehouseServices order={o} pricing={pricing} locale={locale} busy={busy} run={runOrderAction} />}
             {!!o.changeRequests?.length && <section className="change-request-list" aria-label={ow.agreements}>{[...o.changeRequests].reverse().map(request=><article className={`change-request ${request.status}`} key={request.id}><div><span className="eyebrow">{request.status === "pending" ? ow.pending : request.status === "approved" ? ow.approved : ow.declined}</span><h3>{request.title}</h3><p>{request.reason}</p>{request.warehouseServiceRequestId&&<p className="micro">{locale==='ru'?'Подтверждение относится только к этой услуге. Платёжный провайдер не подключён, а выполнение ещё не подтверждено.':isUzbek(locale)?uzText(locale, 'Tasdiq faqat shu xizmatga tegishli. To‘lov provayderi ulanmagan, xizmat bajarilgani hali tasdiqlanmagan.'):'Approval applies only to this service. No payment provider is connected, and fulfilment has not been confirmed.'}</p>}{(request.previousValue||request.proposedValue)&&<p className="change-values"><span>{request.previousValue||"—"}</span><ArrowRight size={16}/><b>{request.proposedValue||"—"}</b></p>}</div><div className="change-amount">{request.amountDelta !== 0 && <strong>{request.amountDelta > 0 ? "+" : ""}{money(request.amountDelta)}</strong>}{request.insuranceDelta ? <small className="micro">{insuranceShare[locale](money(Math.abs(request.insuranceDelta)))}</small> : null}{!operations && request.status === "pending" && <div className="change-actions"><button className="btn secondary" disabled={busy} onClick={()=>void runOrderAction({type:"change-request-respond",id:o.id,requestId:request.id,decision:"declined",expectedAmountDelta:request.amountDelta})}>{ow.reject}</button><button className="btn primary" disabled={busy} onClick={()=>void runOrderAction({type:"change-request-respond",id:o.id,requestId:request.id,decision:"approved",expectedAmountDelta:request.amountDelta})}>{ow.confirm}</button></div>}</div></article>)}</section>}
            {o.storeShippingSettlement && (
              <div
                className={
                  "settlement-box " +
                  (storeShippingExtra(o) ? "attention" : "")
                }
              >
                <Package size={22} />
                <div>
                   <h3>{ow.managerConfirmed}</h3>
                  <p>
                     {ow.actual}:{" "}
                    {usd(o.storeShippingSettlement.actualUsd)} ·{" "}
                    {money(o.storeShippingSettlement.actual)}.
                  </p>
                  <p>
                     {ow.reservedAtCheckout}:{" "}
                    {money(o.storeShippingSettlement.estimated)}.
                  </p>
                  <strong>
                    {o.storeShippingSettlement.refund
                       ? storeShippingCredited((operations ? orderAccount.get(o.id)?.state : state)?.entries ?? [], o)
                         ? ow.refundToBalance + " " +
                          money(storeShippingCredited((operations ? orderAccount.get(o.id)?.state : state)?.entries ?? [], o))
                         : storeShippingNotCredited[locale](money(o.storeShippingSettlement.refund))
                      : o.storeShippingExtraApproved
                         ? ow.extraApproved + ": " +
                          money(o.storeShippingSettlement.extra)
                        : o.storeShippingSettlement.extra
                           ? ow.needApprove + " " +
                            money(o.storeShippingSettlement.extra)
                           : ow.reserveMatch}
                  </strong>
                </div>
                {o.storeShippingSettlement.refund > 0 && (
                  <Link href="/balance" className="text-link">
                     {ow.balance}
                    <ArrowUpRight size={16} />
                  </Link>
                )}
              </div>
            )}
            {o.settlement && (
              <div
                className={"settlement-box " + (isExtra(o) ? "attention" : "")}
              >
                <Scale size={22} />
                <div>
                  <h3>
                    {isExtra(o)
                       ? ow.shippingOver
                      : o.settlement.refund
                         ? ow.shippingCheaper
                         : ow.shippingRecalculated}
                  </h3>
                  <p>
                    {ow.payableWeight}: {kgText(o.settlement.chargeableWeight, locale)} {locale === "ru" || locale === "oz" ? "кг." : "kg."} {ow.cost}: {money(o.settlement.shipping)}.
                  </p>
                  <strong>
                    {o.settlement.refund
                       ? ow.refundToBalance + " " +
                        money(o.settlement.refund) +
                         ""
                      : o.extraApproved
                         ? ow.extraApproved + ": " + money(o.settlement.extra)
                        : o.settlement.extra
                           ? ow.needApprove + " " + money(o.settlement.extra)
                           : ow.noExtra}
                  </strong>
                </div>
                {o.settlement.refund > 0 && (
                  <Link href="/balance" className="text-link">
                     {ow.balance}
                    <ArrowUpRight size={16} />
                  </Link>
                )}
              </div>
            )}
            {isExtra(o) && !operations && !pendingChange(o) && (
              <button
                className="btn primary"
                onClick={() =>
                  setConfirmation({
                    id: o.id,
                    cancel: false,
                    amount: extraAmount(o),
                    storeShipping: Boolean(storeShippingExtra(o)),
                    customs: !storeShippingExtra(o) && !warehouseExtra(o),
                  })
                }
              >
                {ow.checkExtra}
                <ArrowRight size={16} />
              </button>
            )}
            {operations && <OperatorExtraCharges order={o} run={runOrderAction} locale={locale} canRecord={hasPermission(user,'finance.write')} telegram={orderAccount.get(o.id)?.state.communication.telegramEnabled === true} />}
            {operations && <OperatorParcelClaims order={o} run={runOrderAction} locale={locale} telegram={orderAccount.get(o.id)?.state.communication.telegramEnabled === true} />}
            {operations && <OperatorOrderTools order={o} notifications={orderAccount.get(o.id)?.state.notifications.filter((item) => item.orderId === o.id) ?? []} run={runOrderAction} locale={locale} telegram={orderAccount.get(o.id)?.state.communication.telegramEnabled === true} />}
              </TabsContent>
              <TabsContent value="contact" className="ops-order-panel" forceMount>
                <OperatorOrderContacts order={o} account={orderAccount.get(o.id)} locale={locale}/>
                {hasPermission(user,"customers.manage")&&orderAccount.get(o.id)&&<Link className="btn secondary ops-customer-link" href={operatorCustomerPath(orderAccount.get(o.id)!.id)}>{desk.client}<ArrowUpRight size={16} aria-hidden="true"/></Link>}
            {operations && <OperatorOrderCommunication order={o} customerName={orderAccount.get(o.id)?.name ?? ""} customerEmail={orderAccount.get(o.id)?.id.replace(/^email:/, "") ?? ""} recipientAvailable={Boolean(orderAccount.get(o.id))} run={runOrderAction} locale={locale} telegram={orderAccount.get(o.id)?.state.communication.telegramEnabled === true} />}
              </TabsContent>
              <TabsContent value="quote" className="ops-order-panel">
                {!o.checkoutSnapshot&&<section className="ops-legacy-quote"><h3>{desk.quotePrevious}</h3><CostLines q={o.quote} storeReserveWaived={o.product.sourceShippingEstimated === true} locale={locale} promoCode={o.promo?.code}/></section>}
                <OrderCheckoutBreakdown order={o} entries={orderAccount.get(o.id)?.state.entries ?? []} locale={locale} embedded />
              </TabsContent>
              <TabsContent value="history" className="ops-order-panel">
            <OrderDocuments orderId={o.id} accountId={orderAccount.get(o.id)?.id} operatorMode={operations} locale={state.communication.language}/>
            <div className="order-bottom ops-history">
              <h3>{desk.events}</h3>
              <div className="order-detail-grid">
                <div>
                    {o.customsConsent && (
                      <p className="micro">
                        {ow.customsAccepted}:{" "}
                        {new Date(o.customsConsent.acceptedAt).toLocaleString(
                          localeTag(locale),
                        )}
                        .
                      </p>
                    )}
                    {o.balanceUsed > 0 && (
                      <p className="micro">
                        {ow.balanceUsed}: {money(o.balanceUsed)}
                      </p>
                    )}
                    {o.settlement && (
                      <p className="micro">
                        {ow.actualWeight}: {formatKg(o.settlement.actualWeight, locale)} {locale === "ru" ? "кг" : isUzbek(locale) ? uzText(locale, "kg") : "kg"} · {ow.dimensional}: {formatKg(o.settlement.dimensionalWeight, locale)} {locale === "ru" ? "кг" : isUzbek(locale) ? uzText(locale, "kg") : "kg"}
                      </p>
                    )}
                  </div>
                  <ol className="history-list">
                    {[...o.history].reverse().map((h, i) => (
                      <li key={i}>
                        <time>{new Date(h.at).toLocaleString(localeTag(locale))}</time>
                        <p>{renderHistory(h, locale)}</p>
                      </li>
                    ))}
                  </ol>
                </div>
            </div>
              </TabsContent>
            </Tabs>
            </div>}
          </details>
          );
        })
      )}
      {operations && viewReady && opsFilterCurrent && opsCursor && <button type="button" className="btn secondary full" disabled={opsRefreshing} onClick={() => void loadMoreOperations()}>
        {locale === "ru" ? `Показать ещё · ${opsPage.length} из ${opsTotal}` : isUzbek(locale) ? uzText(locale, `Yana ko‘rsatish · ${opsPage.length} / ${opsTotal}`) : `Show more · ${opsPage.length} of ${opsTotal}`}
      </button>}
      {operations && canSetTracking && trackingOrder && (
        <OperatorTrackingEditor key={trackingOrder.id} order={trackingOrder} locale={locale} run={runOrderAction} onClose={() => setTrackingOrderId(null)} />
      )}
      {operations && <AlertDialog open={Boolean(archive && purgeTarget)} onOpenChange={open=>{if(!open&&!busy)setPurgeTarget(null)}}>
        <AlertDialogContent onCloseAutoFocus={event=>{event.preventDefault();archiveSummary.current?.focus()}}>
          <AlertDialogTitle>{deletion.title}</AlertDialogTitle>
          <AlertDialogDescription>{deletion.body}</AlertDialogDescription>
          <ul className="ops-purge-lines">{purgeTarget?.orders.map(item=><li key={item.id}><b>{item.id}</b> · {item.name}{item.recipient&&` · ${item.recipient}`}</li>)}</ul>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{staffCopy.back}</AlertDialogCancel>
            <AlertDialogAction disabled={busy} variant="destructive" onClick={event=>{
              event.preventDefault();
              if(purgeTarget?.accountId && purgeTarget.orders.length) void changeTestOrders({kind:"purge",id:purgeTarget.id,accountId:purgeTarget.accountId,orderId:purgeTarget.orders[0].id,confirm:true});
            }}>{busy?ow.saving:deletion.purge}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
      {operations && <AlertDialog open={Boolean(archive && testOrderToRemove)} onOpenChange={open => { if (!open && !busy) setTestOrderToRemove(null); }}>
        <AlertDialogContent onCloseAutoFocus={event => {
          event.preventDefault();
          const trigger = archiveTrigger.current;
          if (trigger?.isConnected) trigger.focus();
          else archiveSummary.current?.focus();
          archiveTrigger.current = null;
        }}>
          <AlertDialogTitle>{removal?.accountId ? staffCopy.removeTitle : testCopy.title}</AlertDialogTitle>
          <AlertDialogDescription>{removal && <b>{removal.id} · </b>}{removal && (removal.accountId ? staffCopy.removeBody(removal.count) : testCopy.description(removal.count))}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{ops.back}</AlertDialogCancel>
            <AlertDialogAction disabled={busy} variant="destructive" onClick={event => {
              event.preventDefault();
              if (testOrderToRemove) void changeTestOrders({ kind: "archive", orderId: testOrderToRemove.id, revision: testOrderToRemove.revision, confirm: true, ...(testOrderToRemove.accountId ? { accountId: testOrderToRemove.accountId } : {}) });
            }}>{busy ? ow.saving : removal?.accountId ? staffCopy.remove : testCopy.remove}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
      {operations && <AlertDialog open={Boolean(cancelTarget)} onOpenChange={open => { if (!open && !busy) setCancelTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogTitle>{staffCopy.cancelTitle}</AlertDialogTitle>
          <AlertDialogDescription>{cancelSubject ? `${cancelSubject.id} · ${cancelSubject.name}. ${staffCopy.cancelBody}` : staffCopy.cancelBody}</AlertDialogDescription>
          {cancelSubject && cancelSubject.batchSize>1 && <div>
            <label className="ops-cancel-all"><input type="checkbox" checked={cancelAll} disabled={busy} onChange={event=>setCancelAll(event.target.checked)}/>{deletion.all} ({cancelSubject.batchSize})</label>
            {!cancelAll && <small>{deletion.single}</small>}
          </div>}
          <div className="field">
            <label htmlFor="ops-cancel-reason">{staffCopy.reason}</label>
            <input id="ops-cancel-reason" maxLength={200} value={cancelReason} placeholder={staffCopy.reasonPlaceholder} onChange={event => setCancelReason(event.target.value)} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{staffCopy.back}</AlertDialogCancel>
            <AlertDialogAction disabled={busy} variant="destructive" onClick={async event => {
              event.preventDefault();
              if (!cancelTarget) return;
              const reason = cancelReason.trim();
              setBusy(true);
              try {
                if (await runOrderAction({ type: "operator-cancel", id: cancelTarget.id, byStaff:true, ...(cancelAll && cancelTarget.batchSize>1 ? {batchSize:cancelTarget.batchSize}:{}), ...(reason ? { reason } : {}) })) {
                  toast.success(staffCopy.cancelled);
                  setCancelTarget(null);
                }
              } finally { setBusy(false); }
            }}>{busy ? ow.saving : staffCopy.cancel}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
      {operations && <AlertDialog open={Boolean(operatorDecision)} onOpenChange={open=>{if(!open&&!busy)setOperatorDecision(null)}}>
        <AlertDialogContent>
          <AlertDialogTitle>{decisionCopy.title}</AlertDialogTitle>
          <AlertDialogDescription>{decisionCopy.body}</AlertDialogDescription>
          {operatorDecision && <div className="confirm-price">
            {operatorDecision.kind==="accept"
              ? <><span>{desk.checkout}</span><strong>{operatorDecision.requestId}</strong></>
              : <><span>{ops.pendingAmount} · {ops.positions.toLocaleLowerCase()} {operatorDecision.lines}</span><strong>{money(operatorDecision.amount)}</strong></>}
          </div>}
          {operatorDecisionError && <p className="notice error" role="alert">{operatorDecisionError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{ops.back}</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={event=>{event.preventDefault();void submitOperatorDecision()}}>
              {busy?ow.saving:decisionCopy.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
      <Modal
        open={!!confirmingCustoms}
        onClose={() => { if (!busy) setCustomsOrder(null); }}
        title={customsWords[locale].title}
        description={customsWords[locale].description}
      >
        <form onSubmit={(e) => { e.preventDefault(); void finishCustoms(); }}>
          <div className="field">
            <label htmlFor="actual-customs">{customsWords[locale].actual}</label>
            <input id="actual-customs" type="number" inputMode="decimal" required min="0" max="100000" step=".01" value={actualCustoms} onChange={(e) => setActualCustoms(e.target.value)} />
          </div>
          {confirmingCustoms && <div className="confirm-price"><span>{customsWords[locale].prepaid}</span><strong>{money(confirmingCustoms.quote.customsDuty ?? 0)}</strong></div>}
          <button className="btn primary full" disabled={busy}>{busy ? ow.saving : ow.saveRecalculate}<Check size={18} /></button>
        </form>
      </Modal>
      <Modal
        open={!!confirmingStoreShipping}
        onClose={() => {
          if (!busy) setStoreShippingOrder(null);
        }}
        title={ow.storeModalTitle}
        description={ow.storeModalDescription}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            finishStoreShipping();
          }}
        >
          <div className="field">
            <label htmlFor="actual-store-shipping">
               {ow.actualStoreShipping}
            </label>
            <input
              id="actual-store-shipping"
              type="number"
              inputMode="decimal"
              required
              min="0"
              max="10000"
              step=".01"
              value={actualStoreShipping}
              onChange={(e) => setActualStoreShipping(e.target.value)}
            />
          </div>
          {confirmingStoreShipping && (
            <div className="confirm-price">
               <span>{ow.reserved}</span>
              <strong>
                {money(confirmingStoreShipping.quote.sourceShipping ?? 0)}
              </strong>
            </div>
          )}
          <button className="btn primary full" disabled={busy}>
             {busy ? ow.saving : ow.saveRecalculate}
            <Check size={18} />
          </button>
        </form>
      </Modal>
      <Modal
        open={!!receiving}
        onClose={() => {
          if (!busy) setWarehouse(null);
        }}
        title={ow.warehouseModalTitle}
        description={ow.warehouseModalDescription}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            finishReceiving();
          }}
        >
          <div className="two-fields">
            {[
              ...ow.dimensions,
            ].map((l, i) => (
              <div className="field" key={l}>
                <label htmlFor={"dim-" + i}>{l}</label>
                <input
                  id={"dim-" + i}
                  type="number"
                  inputMode="decimal"
                  required
                  min=".01"
                  max={i ? 300 : 500}
                  step=".01"
                  value={dims[i]}
                  onChange={(e) =>
                    setDims(dims.map((n, j) => (j === i ? e.target.value : n)))
                  }
                />
              </div>
            ))}
          </div>
          {receivingParcel.length > 1 && (
            <p className="micro">{weighWords[locale].parcel(receivingParcel.map((item) => item.id).join(", "))}</p>
          )}
          {receivingWaiting.length > 0 && (
            <div className="field">
              <p className="micro warning-text">{weighWords[locale].waiting(receivingWaiting.map((item) => item.id).join(", "))} {weighWords[locale].waitHint}</p>
              <label><input type="checkbox" checked={weighWithout} onChange={(event) => setWeighWithout(event.target.checked)} /> {weighWords[locale].without}</label>
            </div>
          )}
          {calc && receiving ? (
            <div className="receiving-preview">
              <dl className="cost-lines">
                <div>
                   <dt>{ow.volumeWeight}</dt>
                   <dd>{kgText(calc.dimensionalWeight, locale)} {locale === "ru" || locale === "oz" ? "кг" : "kg"}</dd>
                </div>
                <div>
                   <dt>{ow.payableWeight}</dt>
                   <dd>{kgText(calc.chargeableWeight, locale)} {locale === "ru" || locale === "oz" ? "кг" : "kg"}</dd>
                </div>
                <div>
                   <dt>{ow.paidShipping}</dt>
                  <dd>
                    {formatSum(receivingPaid, locale)}
                  </dd>
                </div>
                <div>
                   <dt>{ow.afterWeighing}</dt>
                  <dd>{formatSum(calc.shipping, locale)}</dd>
                </div>
              </dl>
              <div
                className={"result-line " + (calcDiff < 0 ? "warning-text" : "")}
              >
                <span>
                   {calcDiff < 0 ? ow.requestExtra : ow.returnBalance}
                </span>
                <strong>{formatSum(Math.abs(calcDiff), locale)}</strong>
              </div>
            </div>
          ) : (
            <p role="alert" className="warning-text">
               {ow.invalidValues}
            </p>
          )}
          <button className="btn primary full" disabled={!calc || busy || (receivingWaiting.length > 0 && !weighWithout)}>
             {busy ? ow.saving : ow.confirmRecalculate}
            <Check size={18} />
          </button>
        </form>
      </Modal>
      <AlertDialog
        open={!!confirmation}
        onOpenChange={(v) => {
          if (!v && !busy) setConfirmation(null);
        }}
      >
        <AlertDialogContent>
          {/* Paying and every доплата read the same: the title with the amount, one provider line, one verb on the button. */}
          <AlertDialogTitle>
            {confirmation?.change
               ? (confirmation.change.decision === "approved" ? dialogCopy[locale].approveTitle : dialogCopy[locale].declineTitle)(confirmation.change.title)
              : confirmation?.cancel
               ? ow.cancelTitle
              : confirmation?.payment
                 ? groupCopyFor(locale).pay.payTitle
                 : groupCopyFor(locale).pay.extraTitle(formatSum(confirmation?.amount ?? 0, locale))}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {confirmation?.change
              ? confirmation.change.decision === "declined"
                ? dialogCopy[locale].declined
                : confirmation.change.delta > 0
                  ? `${dialogCopy[locale].up(formatSum(confirmation.amount, locale))} ${groupCopyFor(locale).pay.provider}`
                  : dialogCopy[locale].down(formatSum(confirmation.amount, locale))
              : confirmation?.cancel ? (
                confirmation.manualRefund ? cancellationCopy[locale].manual : confirmation.amount > 0 ? ow.cancelDescription : dialogCopy[locale].cancelUnpaid
              ) : groupCopyFor(locale).pay.provider}
          </AlertDialogDescription>
          {confirmation?.change?.decision === "approved" && <div className="confirm-price">
            <span>{dialogCopy[locale].delta}</span>
            <strong>{confirmation.change.delta > 0 ? "+" : "−"}{formatSum(confirmation.amount, locale)}</strong>
          </div>}
          {(confirmation?.payment || (confirmation?.cancel && confirmation.amount > 0)) && <div className="confirm-price">
            <span>{confirmation?.cancel ? ow.refund : groupCopyFor(locale).payable}</span>
            <strong>{formatSum(confirmation?.amount ?? 0, locale)}</strong>
          </div>}
          {!!confirmation?.manualRefund && <div className="confirm-price">
            <span>{cancellationCopy[locale].refund}</span>
            <strong>{formatSum(confirmation.manualRefund, locale)}</strong>
          </div>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{ow.back}</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={async (e) => {
                e.preventDefault();
                if (!confirmation || busy) return;
                setBusy(true);
                const ok = await act(
                  confirmation.change
                    ? { type: "change-request-respond", id: confirmation.id, requestId: confirmation.change.requestId, decision: confirmation.change.decision, expectedAmountDelta: confirmation.change.delta }
                  : confirmation.cancel
                    ? { type: "cancel", id: confirmation.id }
                    : confirmation.payment
                      ? confirmation.batchId
                        ? { type: "payment-demo-batch", batchId: confirmation.batchId, amount: confirmation.amount }
                        : { type: "payment-demo", id: confirmation.id }
                    : confirmation.extraCharge
                      ? { type: "extra-charge-pay", id: confirmation.id, chargeId: confirmation.extraCharge, amount: confirmation.amount }
                    : confirmation.customs
                      ? { type: "approve-customs-extra", id: confirmation.id, amount: confirmation.amount }
                    : confirmation.storeShipping
                      ? {
                          type: "approve-store-shipping-extra",
                          id: confirmation.id,
                          amount: confirmation.amount,
                        }
                      : {
                        type: "approve-extra",
                        id: confirmation.id,
                        amount: confirmation.amount,
                        },
                  // Waits for a save already in flight instead of being dropped: every failure then says why.
                  { queue: true },
                );
                setBusy(false);
                // A refusal (the amount changed, a stale revision) already said why in a toast and brought the fresh
                // order: close, so the card shows the new amount instead of a dialog that would repeat the old one.
                setConfirmation(null);
                if (ok) toast.success(confirmation.cancel || confirmation.change ? ow.saveChanges : confirmation.payment ? groupCopyFor(locale).pay.paidToast : groupCopyFor(locale).pay.extraToast);
              }}
            >
              {busy
                 ? ow.saving
                : confirmation?.change
                   ? (confirmation.change.decision === "approved" ? ow.confirm : ow.reject)
                : confirmation?.cancel
                   ? ow.cancelOrder
                   : confirmation?.payment ? groupCopyFor(locale).pay.payConfirm : groupCopyFor(locale).pay.extraConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
export function PricingManager({
  value,
  locale,
  onSaved,
  onDirtyChange,
}: {
  value: Pricing;
  locale: Locale;
  onSaved: (next: Pricing) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  // Soum sums in the screen language ("сум" / "so‘m" / "UZS"), as on the customer pages.
  const money = (amount: number) => formatSum(amount, locale);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState(countries[0]);
  const isDirty=JSON.stringify(draft)!==JSON.stringify(value);
  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);
  const serviceWords = pickLocale({
    ru: { title: "Услуги и тарифы склада", intro: "Настройте цену за единицу и при необходимости отдельные тарифы по стране отправки. Фиксированная цена услуги в корзине входит в сумму заказа и оплачивается вместе с ним; если склад не сможет её выполнить, отметьте услугу недоступной — сумма вернётся на баланс клиента. Услуга после приёмки по-прежнему оплачивается отдельно, после согласия клиента. Тариф в долларах пересчитывается по курсу Atlas. Процент от стоимости посылки (гарантия сохранности Atlas) считается сам и сразу входит в сумму заказа. Снимок условий сохраняется в заказе; списаний и реального выполнения пока нет.", add: "Добавить услугу", enabled: "Доступна клиентам", required: "Обязательна при оформлении", stage: "Когда показывать", checkout: "В корзине", warehouse: "После приёмки", unit: "Единица тарифа", pricing: "Ценообразование", fixed: "Фиксированный тариф", quote: "Цена после проверки оператором", baseFee: "Базовый тариф за единицу, сум", baseFeeUsd: "Базовый тариф за единицу, $", countryFee: "Тариф за единицу для страны, сум", titleLabel: "Название", description: "Описание", remove: "Отключить", percentMode: "Процент от стоимости посылки", percent: "Процент, %", percentHigh: "Процент выше порога, %", threshold: "Порог стоимости посылки, $", minimum: "Минимум за посылку, сум" },
    uz: { title: "Ombor xizmatlari va tariflari", intro: "Birlik narxini va kerak bo‘lsa jo‘natish mamlakati bo‘yicha alohida tarifni belgilang. Savatdagi xizmatning belgilangan narxi buyurtma summasiga kiradi va u bilan birga to‘lanadi; ombor uni bajara olmasa, xizmatni mavjud emas deb belgilang — summa mijoz balansiga qaytadi. Qabuldan keyingi xizmat avvalgidek mijoz roziligidan keyin alohida to‘lanadi. Dollardagi tarif Atlas kursi bo‘yicha hisoblanadi. Posilka qiymatidan foiz (Atlas saqlash kafolati) o‘zi hisoblanadi va darhol buyurtma summasiga kiradi. Shartlar buyurtmada saqlanadi; haqiqiy yechib olish va bajarish hali yo‘q.", add: "Xizmat qo‘shish", enabled: "Mijozlarga ochiq", required: "Rasmiylashtirishda majburiy", stage: "Qachon ko‘rsatish", checkout: "Savatda", warehouse: "Qabuldan keyin", unit: "Tarif birligi", pricing: "Narxlash", fixed: "Belgilangan tarif", quote: "Operator tekshirgach narx", baseFee: "Birlik uchun asosiy tarif, so‘m", baseFeeUsd: "Birlik uchun asosiy tarif, $", countryFee: "Mamlakat uchun birlik tarifi, so‘m", titleLabel: "Nomi", description: "Tavsif", remove: "O‘chirish", percentMode: "Posilka qiymatidan foiz", percent: "Foiz, %", percentHigh: "Chegaradan yuqori foiz, %", threshold: "Posilka qiymati chegarasi, $", minimum: "Posilka uchun minimum, so‘m" },
    en: { title: "Warehouse services and rates", intro: "Set a per-unit rate and optional dispatch-country overrides. A fixed rate of a cart service is part of the order total and paid with the order; if the warehouse cannot do it, mark the service unavailable and the amount returns to the customer's balance. A service after intake is still paid separately, after the customer approves it. A USD rate is converted at the Atlas rate. A percent of the parcel value (the Atlas safe-arrival guarantee) is calculated automatically and is part of the order total. Terms are snapshotted on the order; no real charge or fulfilment is connected yet.", add: "Add service", enabled: "Available to customers", required: "Required at checkout", stage: "When to offer", checkout: "In cart", warehouse: "After intake", unit: "Pricing unit", pricing: "Pricing mode", fixed: "Fixed tariff", quote: "Operator quote after review", baseFee: "Base rate per unit, UZS", baseFeeUsd: "Base rate per unit, $", countryFee: "Rate per unit for country, UZS", titleLabel: "Title", description: "Description", remove: "Deactivate", percentMode: "Percent of parcel value", percent: "Percent, %", percentHigh: "Percent above threshold, %", threshold: "Parcel value threshold, $", minimum: "Minimum per parcel, UZS" },
  }, locale);
  const pricingWords = pickLocale({
    ru: {
      title: "Единые тарифы Atlas",
      updated: "Обновлено",
      default: "по умолчанию",
      estimateNotice: "Настройки расчёта Atlas не являются предложением перевозчика, склада или платёжного провайдера. Новые значения применяются к новым и обновляемым расчётам; уже оформленные заказы сохраняют исходные условия.",
      fx: "Сум за 1 USD",
      perKg: "Экспресс-доставка за кг, USD",
      standardPerKg: "Обычная доставка за кг, USD",
      perKgNote: (usd: string, soum: string) => `В сумах доставка за кг считается по курсу: ${usd} = ${soum}.`,
      service: "Сервисный сбор Atlas",
      buyout: "Комиссия за выкуп",
      conversion: "Комиссия за конвертацию",
      deliveryMargin: "Маржа доставки",
      lineFee: "Общий сбор за позицию, сум",
      reserve: "Резерв международной доставки",
      divisor: "Делитель объёмного веса",
      storeFreeFrom: "Бесплатная доставка магазина от, USD",
      lineFeeNote: "Общий сбор применяется к каждой товарной позиции. Он не заменяет тариф отдельно запрошенной услуги склада.",
      countryTitle: "Тарифы по фактической стране отправки",
      countryNote: "Выберите страну, откуда магазин фактически отправляет товар. Пустое поле наследует общий тариф. Смена настроек не пересчитывает оформленные заказы.",
      countryLabel: "Страна отправки",
      baseRate: "общий тариф",
      currencies: "Курсы валют к USD",
      currencyNote: "Курсы задаются вручную и не подключены к онлайн-источнику. Значение USD фиксировано.",
      perKgCountry: "Экспресс-доставка за кг",
      standardPerKgCountry: "Обычная доставка за кг",
      lineFeeCountry: "Общий сбор за позицию",
      newQuotes: "Новые значения используются при создании или обновлении расчёта. Снимки оформленных заказов остаются неизменными.",
      save: "Сохранить тарифы",
      saving: "Сохраняем…",
      saved: "Единые тарифы обновлены. Новые расчёты будут использовать их.",
    },
    uz: {
      title: "Atlas yagona tariflari",
      updated: "Yangilangan",
      default: "standart",
      estimateNotice: "Atlas hisob sozlamalari tashuvchi, ombor yoki to‘lov provayderining taklifi yoki amaldagi tarifi emas. Yangi qiymatlar yangi va yangilanadigan hisob-kitoblarga qo‘llanadi; rasmiylashtirilgan buyurtmalar o‘zgarmaydi.",
      fx: "1 USD uchun so‘m",
      perKg: "Ekspress yetkazib berish, kg uchun USD",
      standardPerKg: "Oddiy yetkazib berish, kg uchun USD",
      perKgNote: (usd: string, soum: string) => `Kg uchun yetkazib berish so‘mda kurs bo‘yicha hisoblanadi: ${usd} = ${soum}.`,
      service: "Atlas xizmat haqi",
      buyout: "Xarid komissiyasi",
      conversion: "Konvertatsiya komissiyasi",
      deliveryMargin: "Yetkazib berish marjasi",
      lineFee: "Har bir tovar qatori uchun umumiy yig‘im, so‘m",
      reserve: "Xalqaro yetkazib berish zaxirasi",
      divisor: "Hajmiy vazn bo‘luvchisi",
      storeFreeFrom: "Do‘kon yetkazishi bepul, USD dan",
      lineFeeNote: "Umumiy yig‘im har bir tovar qatoriga qo‘llanadi. U alohida so‘ralgan ombor xizmati tarifini almashtirmaydi.",
      countryTitle: "Haqiqiy jo‘natish mamlakati bo‘yicha tariflar",
      countryNote: "Do‘kon mahsulotni haqiqatda qaysi mamlakatdan yuborishini tanlang. Bo‘sh maydon umumiy tarifdan foydalanadi. Rasmiylashtirilgan buyurtmalar qayta hisoblanmaydi.",
      countryLabel: "Jo‘natish mamlakati",
      baseRate: "umumiy tarif",
      currencies: "USD ga nisbatan valyuta kurslari",
      currencyNote: "Kurslar qo‘lda kiritiladi va onlayn manbaga ulanmagan. USD qiymati o‘zgarmaydi.",
      perKgCountry: "Ekspress yetkazib berish, kg uchun",
      standardPerKgCountry: "Oddiy yetkazib berish, kg uchun",
      lineFeeCountry: "Har bir tovar qatori uchun umumiy yig‘im",
      newQuotes: "Yangi qiymatlar yangi yoki yangilanadigan hisob-kitobda ishlatiladi. Rasmiylashtirilgan buyurtma nusxalari o‘zgarmaydi.",
      save: "Tariflarni saqlash",
      saving: "Saqlanmoqda…",
      saved: "Yagona tariflar yangilandi. Yangi hisob-kitoblarda ular qo‘llanadi.",
    },
    en: {
      title: "Atlas central tariffs",
      updated: "Updated",
      default: "default",
      estimateNotice: "Atlas calculation settings are not a carrier, warehouse or payment-provider quote or tariff. New values apply to new or refreshed estimates; existing orders keep their original terms.",
      fx: "UZS per 1 USD",
      perKg: "Express delivery per kg, USD",
      standardPerKg: "Standard delivery per kg, USD",
      perKgNote: (usd: string, soum: string) => `Delivery per kg in soum follows the rate: ${usd} = ${soum}.`,
      service: "Atlas service fee",
      buyout: "Buyout commission",
      conversion: "Conversion commission",
      deliveryMargin: "Delivery margin",
      lineFee: "General fee per item line, UZS",
      reserve: "International delivery reserve",
      divisor: "Dimensional-weight divisor",
      storeFreeFrom: "Free store delivery from, USD",
      lineFeeNote: "This general fee applies to each product line. It is separate from a requested warehouse service rate.",
      countryTitle: "Rates by actual dispatch country",
      countryNote: "Choose the country the merchant actually dispatches the item from. Blank fields inherit the global rate. Saved orders are not recalculated when settings change.",
      countryLabel: "Dispatch country",
      baseRate: "global rate",
      currencies: "Currency rates to USD",
      currencyNote: "Rates are entered manually and are not connected to a live market feed. USD is fixed.",
      perKgCountry: "Express delivery per kg",
      standardPerKgCountry: "Standard delivery per kg",
      lineFeeCountry: "General fee per item line",
      newQuotes: "New values are used when a quote is created or refreshed. Existing order snapshots remain unchanged.",
      save: "Save tariffs",
      saving: "Saving…",
      saved: "Central tariffs updated. New calculations will use them.",
    },
  }, locale);
  const countryLabels: Record<string, Record<Locale, string>> = {
    "США": /*@__PURE__*/withCyrillic({ ru: "США", uz: "AQSh", en: "United States" }),
    "Испания": /*@__PURE__*/withCyrillic({ ru: "Испания", uz: "Ispaniya", en: "Spain" }),
    "Германия": /*@__PURE__*/withCyrillic({ ru: "Германия", uz: "Germaniya", en: "Germany" }),
    "Великобритания": /*@__PURE__*/withCyrillic({ ru: "Великобритания", uz: "Buyuk Britaniya", en: "United Kingdom" }),
    "Франция": /*@__PURE__*/withCyrillic({ ru: "Франция", uz: "Fransiya", en: "France" }),
    "Италия": /*@__PURE__*/withCyrillic({ ru: "Италия", uz: "Italiya", en: "Italy" }),
    "Румыния": /*@__PURE__*/withCyrillic({ ru: "Румыния", uz: "Ruminiya", en: "Romania" }),
    "Китай": /*@__PURE__*/withCyrillic({ ru: "Китай", uz: "Xitoy", en: "China" }),
    "Турция": /*@__PURE__*/withCyrillic({ ru: "Турция", uz: "Turkiya", en: "Turkey" }),
    "Япония": /*@__PURE__*/withCyrillic({ ru: "Япония", uz: "Yaponiya", en: "Japan" }),
    "Южная Корея": /*@__PURE__*/withCyrillic({ ru: "Южная Корея", uz: "Janubiy Koreya", en: "South Korea" }),
    "ОАЭ": /*@__PURE__*/withCyrillic({ ru: "ОАЭ", uz: "BAA", en: "UAE" }),
    "Канада": /*@__PURE__*/withCyrillic({ ru: "Канада", uz: "Kanada", en: "Canada" }),
    "Австралия": /*@__PURE__*/withCyrillic({ ru: "Австралия", uz: "Avstraliya", en: "Australia" }),
  };
  const updateService = (index: number, patch: Partial<ServiceOffering>) => setDraft((current) => ({ ...current, serviceCatalog: current.serviceCatalog.map((service, serviceIndex) => serviceIndex === index ? { ...service, ...patch } : service) }));
  const addService = () => setDraft((current) => ({ ...current, serviceCatalog: [...current.serviceCatalog, { id: `custom-service-${crypto.randomUUID().slice(0, 8)}`, title: /*@__PURE__*/withCyrillic({ ru: "Новая услуга", uz: "Yangi xizmat", en: "New service" }), description: /*@__PURE__*/withCyrillic({ ru: "", uz: "", en: "" }), requestStage: "warehouse", unit: "package", pricingMode: "operator-quote", feeUzs: 0, countryPrices: {}, enabled: false, required: false }] }));
  const setNumber = (key: "fx" | "perKgUsd" | "standardPerKgUsd" | "margin" | "buyoutFee" | "conversionFee" | "deliveryMargin" | "optionalServices" | "reserve" | "divisor" | "storeShippingFreeFromUsd", raw: string) =>
    setDraft((current) => ({ ...current, [key]: Number(raw) }));
  const [fxBusy, setFxBusy] = useState(false);
  const fxWords = pickLocale({
    ru: { title: "Курс USD → сум", source: "Источник курса", cbu: "Курс продажи банка (запасной — ЦБ) × наценка", manual: "Установленный курс (вручную)", markup: "Наценка к курсу банка", none: "Курс банка ещё не получен: действует установленный курс.", last: (rate: string, date: string, at: string) => `Банк: ${rate} сум на ${date}; проверено ${at}. Сервер обновляет курс раз в 6 часов.`, refresh: "Обновить курс сейчас", failed: "Не удалось получить курс банка.", updated: (fx: string) => `Курс обновлён: ${fx} сум за $1.`, customsTitle: "Таможня (ориентир для клиента)", allowance: "Лимит в месяц на получателя, $", rate: "Ставка, %", perKg: "Минимум за кг, $", helpFee: "«Atlas оплатит таможню», % от суммы корзины", customsNote: "Пустое поле — правило, проверенное на lex.uz 04.10.2026 (ПКМ №244, ПП-4508, УП-174). Пошлина в сумму заказа не входит; комиссия «Atlas оплатит таможню» входит, если клиент её выбрал." },
    uz: { title: "USD → so‘m kursi", source: "Kurs manbai", cbu: "Bank sotish kursi (zaxira — MB) × ustama", manual: "Belgilangan kurs (qo‘lda)", markup: "Bank kursiga ustama", none: "Bank kursi hali olinmagan: belgilangan kurs amal qiladi.", last: (rate: string, date: string, at: string) => `Bank: ${date} uchun ${rate} so‘m; ${at} da tekshirildi. Server kursni har 6 soatda yangilaydi.`, refresh: "Kursni hozir yangilash", failed: "Bank kursini olib bo‘lmadi.", updated: (fx: string) => `Kurs yangilandi: $1 uchun ${fx} so‘m.`, customsTitle: "Bojxona (mijoz uchun taxmin)", allowance: "Qabul qiluvchiga oylik limit, $", rate: "Stavka, %", perKg: "Kg uchun minimum, $", helpFee: "«Bojxonani Atlas to‘laydi», savat summasidan %", customsNote: "Bo‘sh maydon — lex.uz da 04.10.2026 tekshirilgan qoida (VMQ №244, PP-4508, PF-174). Boj buyurtma summasiga kirmaydi; mijoz tanlasa, «Bojxonani Atlas to‘laydi» komissiyasi kiradi." },
    en: { title: "USD → UZS rate", source: "Rate source", cbu: "Bank selling rate (CBU as fallback) × markup", manual: "Set rate (manual)", markup: "Markup on the bank rate", none: "No bank rate yet: the set rate applies.", last: (rate: string, date: string, at: string) => `Bank: ${rate} UZS for ${date}; checked ${at}. The server refreshes it every 6 hours.`, refresh: "Refresh the rate now", failed: "Could not get the bank rate.", updated: (fx: string) => `Rate updated: ${fx} UZS per $1.`, customsTitle: "Customs (estimate shown to customers)", allowance: "Monthly allowance per recipient, $", rate: "Rate, %", perKg: "Minimum per kg, $", helpFee: "“Atlas pays customs”, % of the cart", customsNote: "Empty = the rule checked on lex.uz on 04.10.2026 (CM No. 244, PP-4508, UP-174). Duty is not part of the order sum; the “Atlas pays customs” fee is, when the customer chooses it." },
  }, locale);
  // A tariff saved before delivery was priced in USD shows its soum rate converted at the current rate.
  const usdOf = (soum: number) => Math.round((soum / draft.fx) * 100) / 100;
  const perKgUsd = draft.perKgUsd ?? usdOf(draft.perKg);
  const standardPerKgUsd = draft.standardPerKgUsd ?? standardDeliveryPerKgUsd;
  async function save() {
    setSaving(true);
    try {
      const response = await fetch("/api/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "pricing",
          value: {
            fx: draft.fx,
            perKg: Math.max(1, Math.round(perKgUsd * draft.fx)),
            perKgUsd,
            standardPerKgUsd,
            margin: draft.margin,
            buyoutFee: draft.buyoutFee,
            conversionFee: draft.conversionFee,
            deliveryMargin: draft.deliveryMargin,
            optionalServices: draft.optionalServices,
            reserve: draft.reserve,
            divisor: draft.divisor,
            storeShippingFreeFromUsd: draft.storeShippingFreeFromUsd,
            fxSource: draft.fxSource ?? "manual",
            fxMarkup: draft.fxMarkup ?? 1.012,
            customsAllowanceUsd: draft.customsAllowanceUsd,
            customsRate: draft.customsRate,
            customsMinimumPerKg: draft.customsMinimumPerKg,
            customsHelpFee: draft.customsHelpFee ?? 0.03,
            rates: draft.rates,
            countryOverrides: draft.countryOverrides,
            deliveryDays: draft.deliveryDays,
            standardDeliveryDays: draft.standardDeliveryDays,
            serviceCatalog: draft.serviceCatalog,
          },
        }),
      });
      const data = (await response.json()) as { pricing?: Pricing; error?: string };
      if (!response.ok || !data.pricing)
        throw Error(data.error ?? "Не удалось сохранить тарифы.");
      setDraft(data.pricing);
      onSaved(data.pricing);
      toast.success(pricingWords.saved);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <details className="surface pricing-manager" open>
      <summary>
        <span>
          <b>{pricingWords.title}</b>
          <small>
            {money(value.fx)} / USD · {value.updatedAt
              ? `${pricingWords.updated} ${new Date(value.updatedAt).toLocaleString(localeTag(locale))}`
              : pricingWords.default}
          </small>
        </span>
         <span className="status-badge">{isDirty?(locale==="ru"?"Не сохранено":isUzbek(locale)?uzText(locale, "Saqlanmagan"):"Unsaved"):value.version}</span>
      </summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className="notice warning" role="note">{pricingWords.estimateNotice}</p>
        {/* Where the soum rate comes from: the Central Bank's USD rate × markup (read by the server), or a set rate. */}
        <fieldset className="pricing-fx">
          <legend>{fxWords.title}</legend>
          <div className="pricing-grid">
            <div className="field"><label htmlFor="pricing-fx-source">{fxWords.source}</label>
              <select id="pricing-fx-source" value={draft.fxSource ?? "manual"} onChange={(event) => setDraft((current) => ({ ...current, fxSource: event.target.value as "cbu" | "manual" }))}>
                <option value="cbu">{fxWords.cbu}</option><option value="manual">{fxWords.manual}</option>
              </select></div>
            <div className="field"><label htmlFor="pricing-fx-markup">{fxWords.markup}</label><input id="pricing-fx-markup" type="number" min="1" max="1.2" step="0.001" value={draft.fxMarkup ?? 1.012} disabled={(draft.fxSource ?? "manual") !== "cbu"} onChange={(event) => setDraft((current) => ({ ...current, fxMarkup: Number(event.target.value) }))} /></div>
          </div>
          <p className="micro">{draft.fxCbuRate ? fxWords.last(String(draft.fxCbuRate), draft.fxCbuDate ?? "", draft.fxUpdatedAt ? new Date(draft.fxUpdatedAt).toLocaleString(localeTag(locale)) : "—") : fxWords.none}</p>
          <button type="button" className="btn secondary" disabled={fxBusy} onClick={async () => {
            setFxBusy(true);
            try {
              const response = await fetch("/api/operations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "fx-refresh" }) });
              const data = (await response.json()) as { pricing?: Pricing; error?: string };
              if (!response.ok || !data.pricing) throw Error(data.error ?? fxWords.failed);
              setDraft(data.pricing); onSaved(data.pricing); toast.success(fxWords.updated(String(data.pricing.fx)));
            } catch (error) { toast.error((error as Error).message); } finally { setFxBusy(false); }
          }}>{fxBusy ? "…" : fxWords.refresh}</button>
        </fieldset>
        <div className="pricing-grid">
          {[
            ["fx", pricingWords.fx, 1],
            ["perKgUsd", pricingWords.perKg, 0.01],
            ["standardPerKgUsd", pricingWords.standardPerKg, 0.01],
            ["margin", pricingWords.service, 0.01],
            ["buyoutFee", pricingWords.buyout, 0.01],
            ["conversionFee", pricingWords.conversion, 0.01],
            ["deliveryMargin", pricingWords.deliveryMargin, 0.01],
            ["optionalServices", pricingWords.lineFee, 1],
            ["reserve", pricingWords.reserve, 0.01],
            ["divisor", pricingWords.divisor, 1],
            ["storeShippingFreeFromUsd", pricingWords.storeFreeFrom, 1],
          ].map(([key, label, step]) => (
            <div className="field" key={String(key)}>
              <label htmlFor={`pricing-${key}`}>{label}{["margin", "buyoutFee", "conversionFee", "deliveryMargin", "reserve"].includes(String(key)) ? ", %" : ""}</label>
              <input
                id={`pricing-${key}`}
                type="number"
                required
                min={["margin", "buyoutFee", "conversionFee", "deliveryMargin", "reserve", "optionalServices", "storeShippingFreeFromUsd"].includes(String(key)) ? 0 : Number(step)}
                max={["margin", "buyoutFee", "conversionFee", "deliveryMargin"].includes(String(key)) ? 100 : key === "reserve" ? 200 : undefined}
                step={["margin", "buyoutFee", "conversionFee", "deliveryMargin", "reserve"].includes(String(key)) ? 0.1 : Number(step)}
                value={["margin", "buyoutFee", "conversionFee", "deliveryMargin", "reserve"].includes(String(key)) ? draft[key as "margin" | "buyoutFee" | "conversionFee" | "deliveryMargin" | "reserve"] * 100 : key === "perKgUsd" ? perKgUsd : key === "standardPerKgUsd" ? standardPerKgUsd : draft[key as "fx" | "optionalServices" | "divisor" | "storeShippingFreeFromUsd"]}
                onChange={(event) =>
                  setNumber(
                    key as "fx" | "perKgUsd" | "standardPerKgUsd" | "margin" | "buyoutFee" | "conversionFee" | "deliveryMargin" | "optionalServices" | "reserve" | "divisor" | "storeShippingFreeFromUsd",
                    ["margin", "buyoutFee", "conversionFee", "deliveryMargin", "reserve"].includes(String(key)) ? String(Number(event.target.value) / 100) : event.target.value,
                  )
                }
              />
            </div>
          ))}
        </div>
        <p className="micro">{pricingWords.perKgNote(`$${perKgUsd}`, money(Math.round(perKgUsd * draft.fx)))} {pricingWords.perKgNote(`$${standardPerKgUsd}`, money(Math.round(standardPerKgUsd * draft.fx)))} {pricingWords.lineFeeNote}</p>
        {/* Customs estimate parameters: informational, never part of an order sum; empty = the rule checked on lex.uz. */}
        <fieldset className="pricing-fx">
          <legend>{fxWords.customsTitle}</legend>
          <div className="pricing-grid">
            {([["customsAllowanceUsd", fxWords.allowance, 1, 1], ["customsRate", fxWords.rate, 0.1, 100], ["customsMinimumPerKg", fxWords.perKg, 0.1, 1], ["customsHelpFee", fxWords.helpFee, 0.01, 100]] as const).map(([key, label, step, scale]) => <div className="field" key={key}>
              <label htmlFor={`pricing-${key}`}>{label}</label>
              <input id={`pricing-${key}`} type="number" min="0" step={step} value={draft[key] === undefined ? "" : Math.round(draft[key]! * scale * 1000) / 1000} placeholder={key === "customsAllowanceUsd" ? "200" : key === "customsRate" ? "20" : key === "customsMinimumPerKg" ? "2" : "4.98"}
                onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value === "" ? (key === "customsHelpFee" ? customsHelpShare : undefined) : Number(event.target.value) / scale }))} />
            </div>)}
          </div>
          <p className="micro">{fxWords.customsNote}</p>
        </fieldset>
        <details className="country-pricing">
          <summary>{pricingWords.countryTitle}</summary>
          <p className="micro">{pricingWords.countryNote}</p>
          <div className="field">
            <label htmlFor="pricing-country">{pricingWords.countryLabel}</label>
            <select id="pricing-country" value={selectedCountry} onChange={(event) => setSelectedCountry(event.target.value)}>
              {countries.filter((country) => country !== "Другая страна").map((country) => <option key={country} value={country}>{countryLabels[country]?.[locale] ?? country}</option>)}
            </select>
          </div>
          <div className="pricing-grid country-pricing-grid">
            {([
              ["margin", pricingWords.service, "%"],
              ["buyoutFee", pricingWords.buyout, "%"],
              ["conversionFee", pricingWords.conversion, "%"],
              ["deliveryMargin", pricingWords.deliveryMargin, "%"],
              ["perKgUsd", pricingWords.perKgCountry, "USD"],
              ["standardPerKgUsd", pricingWords.standardPerKgCountry, "USD"],
              ["reserve", pricingWords.reserve, "%"],
              ["optionalServices", pricingWords.lineFeeCountry, locale === "en" ? "UZS" : isUzbek(locale) ? uzText(locale, "so‘m") : "сум"],
            ] as const).map(([key, label, unit]) => {
              const values = draft.countryOverrides[selectedCountry];
              // An override saved in soum before USD rates shows converted and is replaced on edit.
              const override = key === "perKgUsd" ? values?.perKgUsd ?? (values?.perKg === undefined ? undefined : usdOf(values.perKg)) : values?.[key];
              const base = key === "perKgUsd" ? perKgUsd : key === "standardPerKgUsd" ? standardPerKgUsd : draft[key];
              const isRate = unit === "%";
              return <div className="field" key={key}>
                <label htmlFor={`country-pricing-${key}`}>{label}, {unit}</label>
                <input
                  id={`country-pricing-${key}`}
                  type="number"
                  min="0"
                  step={isRate ? "0.1" : unit === "USD" ? "0.01" : "1"}
                  max={isRate ? (key === "reserve" ? 200 : 100) : undefined}
                  value={override === undefined ? "" : isRate ? override * 100 : override}
                  placeholder={`${isRate ? base * 100 : base} (${pricingWords.baseRate})`}
                  onChange={(event) => setDraft((current) => {
                    const countryOverrides = { ...current.countryOverrides };
                    const countryValues = { ...(countryOverrides[selectedCountry] ?? {}) };
                    if (key === "perKgUsd") delete countryValues.perKg;
                    if (event.target.value === "") delete countryValues[key];
                    else countryValues[key] = Number(event.target.value) / (isRate ? 100 : 1);
                    if (Object.keys(countryValues).length) countryOverrides[selectedCountry] = countryValues;
                    else delete countryOverrides[selectedCountry];
                    return { ...current, countryOverrides };
                  })}
                />
              </div>;
            })}
          </div>
        </details>
        {/* Delivery time per region and speed, shown in the home rates table, the example bill, the FAQ and order details. */}
        {([
          ["deliveryDays", siteContent.deliveryDays, locale === "en" ? "Express delivery times by country" : isUzbek(locale) ? uzText(locale, "Mamlakatlar bo‘yicha ekspress yetkazish muddati") : "Сроки экспресс-доставки по странам"],
          ["standardDeliveryDays", siteContent.standardDeliveryDays, locale === "en" ? "Standard delivery times by country" : isUzbek(locale) ? uzText(locale, "Mamlakatlar bo‘yicha oddiy yetkazish muddati") : "Сроки обычной доставки по странам"],
        ] as const).map(([field, fallback, title]) => <details className="country-pricing delivery-days-pricing" key={field}>
          <summary>{title}</summary>
          <p className="micro">{locale === "en" ? "Business days from our warehouse abroad to Tashkent, from and to. Empty fields keep the current value." : isUzbek(locale) ? uzText(locale, "Xorijdagi omborimizdan Toshkentgacha ish kunlari, dan va gacha. Bo‘sh maydon joriy qiymatni saqlaydi.") : "Рабочие дни от нашего склада за рубежом до Ташкента, от и до. Пустое поле оставляет текущее значение."}</p>
          <div className="pricing-grid">
            {deliveryRegions.map((region) => {
              const current = draft[field]?.[region.id] ?? fallback[region.id];
              const set = (index: 0 | 1, raw: string) => setDraft((value) => {
                const days = { ...(value[field] ?? {}) };
                const pair: [number, number] = [...(days[region.id] ?? fallback[region.id] ?? [1, 1])] as [number, number];
                const parsed = Math.round(Number(raw));
                if (!raw || !Number.isFinite(parsed) || parsed < 1) return value;
                pair[index] = Math.min(120, parsed);
                if (pair[0] > pair[1]) pair[index === 0 ? 1 : 0] = pair[index];
                days[region.id] = pair;
                return { ...value, [field]: days };
              });
              const id = `${field === "deliveryDays" ? "days" : "std-days"}-${region.id}`;
              return <div className="field" key={region.id}>
                <label htmlFor={`${id}-from`}>{homeCopy[locale].tariffs.regions[region.id]}</label>
                <span className="days-range">
                  <input id={`${id}-from`} type="number" min="1" max="120" step="1" aria-label={locale === "en" ? "from" : isUzbek(locale) ? uzText(locale, "dan") : "от"} value={current?.[0] ?? ""} onChange={(event) => set(0, event.target.value)} />
                  <span aria-hidden="true">–</span>
                  <input id={`${id}-to`} type="number" min="1" max="120" step="1" aria-label={locale === "en" ? "to" : isUzbek(locale) ? uzText(locale, "gacha") : "до"} value={current?.[1] ?? ""} onChange={(event) => set(1, event.target.value)} />
                </span>
              </div>;
            })}
          </div>
        </details>)}
        <section className="warehouse-service-catalog">
          <div className="warehouse-service-catalog-heading"><div><h3>{serviceWords.title}</h3><p className="micro">{serviceWords.intro}</p></div><button type="button" className="btn secondary" disabled={draft.serviceCatalog.length >= 40} onClick={addService}>{serviceWords.add}</button></div>
          <div className="warehouse-service-catalog-list">{draft.serviceCatalog.map((service, index) => <details className="warehouse-service-config" key={service.id}>
            <summary><span><b>{serviceTitle(service, locale)}</b><small>{service.id} · {service.enabled ? serviceWords.enabled : serviceWords.remove}</small></span><span className="status-badge">{service.pricingMode === "fixed" ? `${serviceFeeForCountry(service, selectedCountry, draft.fx).toLocaleString("ru-RU")} сум / ${service.unit === "package" ? (locale === "ru" ? "посылка" : isUzbek(locale) ? uzText(locale, "posilka") : "package") : service.unit === "item" ? (locale === "ru" ? "шт." : isUzbek(locale) ? uzText(locale, "dona") : "item") : service.unit === "photo" ? (locale === "ru" ? "фото" : isUzbek(locale) ? uzText(locale, "foto") : "photo") : service.unit === "day" ? (locale === "ru" ? "день" : isUzbek(locale) ? uzText(locale, "kun") : "day") : (locale === "ru" ? "30 мин." : isUzbek(locale) ? uzText(locale, "30 daq.") : "30 min")}` : service.pricingMode === "value-percent" ? `${formatPercent(service.valuePercent ?? 0, locale)}${service.valuePercentHigh !== undefined && service.valueThresholdUsd !== undefined ? ` · > $${service.valueThresholdUsd}: ${formatPercent(service.valuePercentHigh, locale)}` : ""}` : serviceWords.quote}</span></summary>
            <div className="warehouse-service-config-body">
              <label className="warehouse-service-toggle"><input type="checkbox" checked={service.enabled} onChange={(event) => updateService(index, { enabled: event.target.checked, required: event.target.checked ? service.required : false })} />{serviceWords.enabled}</label>
              <div className="pricing-grid">
                <div className="field"><label htmlFor={`service-stage-${service.id}`}>{serviceWords.stage}</label><select id={`service-stage-${service.id}`} value={service.requestStage} onChange={(event) => updateService(index, { requestStage: event.target.value as ServiceOffering["requestStage"], required: event.target.value === "checkout" ? service.required : false })}><option value="checkout">{serviceWords.checkout}</option><option value="warehouse">{serviceWords.warehouse}</option></select></div>
                <div className="field"><label htmlFor={`service-unit-${service.id}`}>{serviceWords.unit}</label><select id={`service-unit-${service.id}`} value={service.unit} onChange={(event) => updateService(index, { unit: event.target.value as ServiceOffering["unit"] })}><option value="package">{locale === "ru" ? "посылка" : isUzbek(locale) ? uzText(locale, "posilka") : "package"}</option><option value="item">{locale === "ru" ? "товар" : isUzbek(locale) ? uzText(locale, "tovar") : "item"}</option><option value="day">{locale === "ru" ? "день" : isUzbek(locale) ? uzText(locale, "kun") : "day"}</option><option value="photo">{locale === "ru" ? "фото" : isUzbek(locale) ? uzText(locale, "foto") : "photo"}</option><option value="half-hour">{locale === "ru" ? "30 минут" : isUzbek(locale) ? uzText(locale, "30 daqiqa") : "30 minutes"}</option></select></div>
                <div className="field"><label htmlFor={`service-pricing-${service.id}`}>{serviceWords.pricing}</label><select id={`service-pricing-${service.id}`} value={service.pricingMode} onChange={(event) => { const pricingMode = event.target.value as ServiceOffering["pricingMode"]; updateService(index, { pricingMode, required: pricingMode === "operator-quote" ? false : service.required, ...(pricingMode === "value-percent" ? { requestStage: "checkout" as const, unit: "package" as const, valuePercent: service.valuePercent ?? 0.029 } : {}) }); }}><option value="operator-quote">{serviceWords.quote}</option><option value="fixed">{serviceWords.fixed}</option><option value="value-percent">{serviceWords.percentMode}</option></select></div>
                <div className="field"><label htmlFor={`service-fee-usd-${service.id}`}>{serviceWords.baseFeeUsd}</label><input id={`service-fee-usd-${service.id}`} type="number" min="0" max="10000" step="0.01" disabled={service.pricingMode !== "fixed"} value={service.feeUsd ?? ""} onChange={(event) => updateService(index, { feeUsd: event.target.value === "" ? undefined : Number(event.target.value) })} /></div>
                <div className="field"><label htmlFor={`service-fee-${service.id}`}>{serviceWords.baseFee}</label><input id={`service-fee-${service.id}`} type="number" min="0" max="20000000" step="1" disabled={service.pricingMode !== "fixed" || service.feeUsd !== undefined} value={service.feeUsd !== undefined ? serviceFeeForCountry({ ...service, countryPrices: {} }, undefined, draft.fx) : service.feeUzs} onChange={(event) => updateService(index, { feeUzs: Number(event.target.value) })} /></div>
                <div className="field"><label htmlFor={`service-country-fee-${service.id}`}>{serviceWords.countryFee} · {selectedCountry}</label><input id={`service-country-fee-${service.id}`} type="number" min="0" max="20000000" step="1" disabled={service.pricingMode !== "fixed"} value={service.countryPrices[selectedCountry] ?? ""} placeholder={`${service.feeUzs} (${locale === "ru" ? "общий тариф" : isUzbek(locale) ? uzText(locale, "asosiy tarif") : "base price"})`} onChange={(event) => {
                  const countryPrices = { ...service.countryPrices };
                  if (event.target.value === "") delete countryPrices[selectedCountry]; else countryPrices[selectedCountry] = Number(event.target.value);
                  updateService(index, { countryPrices });
                }} /></div>
                {service.pricingMode === "value-percent" && <>
                  <div className="field"><label htmlFor={`service-percent-${service.id}`}>{serviceWords.percent}</label><input id={`service-percent-${service.id}`} type="number" min="0" max="50" step="0.1" value={Math.round((service.valuePercent ?? 0) * 1000) / 10} onChange={(event) => updateService(index, { valuePercent: Number(event.target.value) / 100 })} /></div>
                  <div className="field"><label htmlFor={`service-minimum-${service.id}`}>{serviceWords.minimum}</label><input id={`service-minimum-${service.id}`} type="number" min="0" max="20000000" step="1000" value={service.valueMinimumUzs ?? ""} onChange={(event) => updateService(index, { valueMinimumUzs: event.target.value === "" ? undefined : Math.round(Number(event.target.value)) })} /></div>
                  <div className="field"><label htmlFor={`service-threshold-${service.id}`}>{serviceWords.threshold}</label><input id={`service-threshold-${service.id}`} type="number" min="0" max="100000" step="1" value={service.valueThresholdUsd ?? ""} onChange={(event) => updateService(index, { valueThresholdUsd: event.target.value === "" ? undefined : Number(event.target.value) })} /></div>
                  <div className="field"><label htmlFor={`service-percent-high-${service.id}`}>{serviceWords.percentHigh}</label><input id={`service-percent-high-${service.id}`} type="number" min="0" max="50" step="0.1" value={service.valuePercentHigh === undefined ? "" : Math.round(service.valuePercentHigh * 1000) / 10} onChange={(event) => updateService(index, { valuePercentHigh: event.target.value === "" ? undefined : Number(event.target.value) / 100 })} /></div>
                </>}
              </div>
              <label className="warehouse-service-toggle"><input type="checkbox" checked={service.required} disabled={!service.enabled || service.requestStage !== "checkout" || service.pricingMode === "operator-quote"} onChange={(event) => updateService(index, { required: event.target.checked })} />{serviceWords.required}</label>
              <div className="warehouse-service-locales">{(["ru", "uz", "en"] as const).map((language) => <fieldset key={language}><legend>{serviceWords.titleLabel} / {serviceWords.description} · {language.toUpperCase()}</legend><div className="field"><label htmlFor={`service-title-${service.id}-${language}`}>{serviceWords.titleLabel}</label><input id={`service-title-${service.id}-${language}`} required maxLength={120} value={service.title[language]} onChange={(event) => updateService(index, { title: { ...service.title, [language]: event.target.value } })} /></div><div className="field"><label htmlFor={`service-description-${service.id}-${language}`}>{serviceWords.description}</label><textarea id={`service-description-${service.id}-${language}`} maxLength={500} rows={3} value={service.description[language]} onChange={(event) => updateService(index, { description: { ...service.description, [language]: event.target.value } })} /></div></fieldset>)}</div>
              <p className="micro">{locale === "ru" ? "Чтобы скрыть существующую услугу, снимите флажок доступности. Удаление отключено, чтобы не ломать историю заказов." : isUzbek(locale) ? uzText(locale, "Mavjud xizmatni yashirish uchun ochiqlik belgisini olib tashlang. Buyurtma tarixini saqlash uchun o‘chirish yo‘q.") : "Deactivate an existing offer instead of deleting it so old orders keep their references."}</p>
            </div>
          </details>)}</div>
        </section>
        <details className="currency-rates">
          <summary>{pricingWords.currencies}</summary>
          <p className="micro">{pricingWords.currencyNote}</p>
          <div className="pricing-grid currency-grid">
            {Object.entries(draft.rates).map(([code, rate]) => (
              <div className="field" key={code}>
                <label htmlFor={`rate-${code}`}>{locale === "ru" ? `1 ${code} в USD` : `1 ${code} → USD`}</label>
                <input
                  id={`rate-${code}`}
                  type="number"
                  required
                  min="0.000001"
                  step="0.000001"
                  value={rate}
                  disabled={code === "USD"}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      rates: {
                        ...current.rates,
                        [code]: Number(event.target.value),
                      },
                    }))
                  }
                />
              </div>
            ))}
          </div>
        </details>
        <p className="micro">{pricingWords.newQuotes}</p>
        <button className="btn primary" disabled={saving||!isDirty}>
          {saving ? pricingWords.saving : pricingWords.save}
          <Check size={18} />
        </button>
      </form>
    </details>
  );
}

function CommunicationPanel({
  value,
  email,
  phone,
  save,
}: {
  value: Communication;
  email: string;
  phone: string;
  save: (value: Communication) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Communication>({
    ...value,
    email: value.email || email,
    phone: value.phone || phone,
  });
  const [saving, setSaving] = useState(false);
  const communicationWords=pickLocale({ru:{eyebrow:'КАНАЛЫ СВЯЗИ',title:'Email и SMS',emailHint:'Статусы, оплата и возвраты',smsHint:'Только важные изменения',phone:'Телефон',language:'Язык интерфейса и уведомлений',save:'Сохранить настройки',saved:'Настройки email и SMS сохранены'},uz:{eyebrow:'ALOQA KANALLARI',title:'Email va SMS',emailHint:'Holatlar, to‘lov va qaytarishlar',smsHint:'Faqat muhim o‘zgarishlar',phone:'Telefon',language:'Interfeys va bildirishnomalar tili',save:'Sozlamalarni saqlash',saved:'Email va SMS sozlamalari saqlandi'},en:{eyebrow:'CONTACT CHANNELS',title:'Email and SMS',emailHint:'Status, payment and refunds',smsHint:'Important changes only',phone:'Phone',language:'Interface and notification language',save:'Save settings',saved:'Email and SMS settings saved'}}, value.language);
  const communicationCopy=value.language==='ru'?{description:'Настройки сохраняются в профиле.',status:'Email и SMS пока не отправляются'}:isUzbek(value.language)?uzText(value.language, {description:'Sozlamalar profilda saqlanadi.',status:'Email va SMS hozircha yuborilmaydi'}):{description:'Preferences are saved to your account.',status:'Email and SMS aren’t sent yet'};
  async function submit() {
    setSaving(true);
    const ok = await save(draft);
    setSaving(false);
    if (ok) toast.success(communicationWords.saved);
  }
  return (
    <section className="surface communication-panel">
      <div className="communication-heading">
         <div><span className="eyebrow">{communicationWords.eyebrow}</span><h2>{communicationWords.title}</h2><p>{communicationCopy.description}</p></div>
         <span className="status-badge">{communicationCopy.status}</span>
      </div>
      <div className="communication-grid">
         <label className={draft.emailEnabled ? "channel-card checked" : "channel-card"}><input type="checkbox" checked={draft.emailEnabled} onChange={(event) => setDraft({ ...draft, emailEnabled: event.target.checked })} /><Mail size={22} /><span><b>Email</b><small>{communicationWords.emailHint}</small></span></label>
         <label className={draft.smsEnabled ? "channel-card checked" : "channel-card"}><input type="checkbox" checked={draft.smsEnabled} onChange={(event) => setDraft({ ...draft, smsEnabled: event.target.checked })} /><MessageSquareText size={22} /><span><b>SMS</b><small>{communicationWords.smsHint}</small></span></label>
      </div>
      <div className="communication-fields">
        <div className="field"><label htmlFor="notice-email">Email</label><input id="notice-email" type="email" autoComplete="email" required={draft.emailEnabled} value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} /></div>
         <div className="field"><label htmlFor="notice-phone">{communicationWords.phone}</label><input id="notice-phone" type="tel" autoComplete="tel" required={draft.smsEnabled} placeholder="+998 90 123 45 67" value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} /></div>
         <div className="field"><label htmlFor="notice-language">{communicationWords.language}</label><select id="notice-language" value={draft.language} onChange={(event) => setDraft({ ...draft, language: event.target.value as Locale })}><option value="ru">Русский</option><option value="uz">O‘zbekcha (lotin)</option><option value="oz">Ўзбекча (кирилл)</option><option value="en">English</option></select></div>
      </div>
       <button className="btn secondary" disabled={saving || (draft.emailEnabled && !draft.email) || (draft.smsEnabled && !draft.phone)} onClick={() => void submit()}>{saving ? "…" : communicationWords.save}<Check size={18} /></button>
    </section>
  );
}

export function NotificationsView() {
  const { state, ready, error, act, user } = useMarket();
  const [noticeFilter, setNoticeFilter] = useState<"all" | "unread" | "orders">("all");
  const locale = state.communication.language;
  const c = noticesCopy[locale];
  const notices = state.notifications.filter(item => noticeFilter === "all" || (noticeFilter === "unread" && !item.read) || (noticeFilter === "orders" && item.orderId));
  // One card per order: the newest update on top, older ones behind "N more updates".
  const grouped = new Map<string, typeof notices>();
  for (const item of [...notices].sort((a, b) => b.at - a.at)) { const key = item.orderId ?? item.id; grouped.set(key, [...(grouped.get(key) ?? []), item]); }
  const groups = [...grouped.values()];
  const unread = state.notifications.filter(item => !item.read).length;
  const counts = { all: state.notifications.length, unread, orders: state.notifications.filter(item => item.orderId).length };
  // Direct links to one message (/notifications?id=… or #…) keep working: show it, open its group and highlight it.
  const [linked, setLinked] = useState("");
  useEffect(() => {
    const read = () => { const url = new URL(window.location.href); setLinked(decodeURIComponent(url.hash.slice(1)) || url.searchParams.get("id") || ""); };
    queueMicrotask(read);
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const linkedFound = ready && !!linked && state.notifications.some(item => item.id === linked);
  useEffect(() => {
    if (!linkedFound) return;
    queueMicrotask(() => setNoticeFilter("all"));
    const timer = window.setTimeout(() => {
      const target = document.getElementById("notice-" + linked);
      if (!target) return;
      const group = target.closest("details");
      if (group) group.open = true;
      target.scrollIntoView({ block: "center" });
      target.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [linkedFound, linked]);
  return (
    <div className="notices-page">
      <header className="orders-head">
        <div><h1>{c.title}</h1>{ready && state.notifications.length > 0 && <p>{unread ? c.unread(unread) : c.allRead}</p>}</div>
        {ready && unread > 0 && <button type="button" className="btn secondary" onClick={() => void act({ type: "notifications-read" })}><CheckCheck size={18} aria-hidden="true" />{c.readAll}</button>}
      </header>
      {!ready ? (
        error
          ? <section className="basket-empty"><span className="basket-empty-icon" aria-hidden="true"><Bell size={28} /></span><h2>{c.signin.title}</h2><p>{c.signin.text}</p><div className="basket-empty-actions"><Link className="btn primary" href="/login?return_to=%2Fnotifications">{c.signin.action}<ArrowRight size={18} aria-hidden="true" /></Link></div></section>
          : <LoadingCards label={c.loading} />
      ) : !state.notifications.length ? (
        <section className="basket-empty"><span className="basket-empty-icon" aria-hidden="true"><Bell size={28} /></span><h2>{c.emptyTitle}</h2><p>{c.emptyText}</p><div className="basket-empty-actions"><Link className="btn primary" href="/order-by-link">{ordersCopy[locale].newOrder}<ArrowRight size={18} aria-hidden="true" /></Link>{state.orders.length > 0 && <Link className="btn secondary" href="/orders">{c.orders}</Link>}</div></section>
      ) : (
        <>
          <div className="notice-filters" role="group" aria-label={c.filtersLabel}>{(["all", "unread", "orders"] as const).map(value => <button type="button" key={value} className={noticeFilter === value ? "active" : ""} aria-pressed={noticeFilter === value} onClick={() => setNoticeFilter(value)}>{c.filters[value]}<b>{counts[value]}</b></button>)}</div>
          {!groups.length ? <p className="cabinet-empty">{c.emptyFilter}</p> : <ul className="notices-list">
            {groups.map(([item, ...history]) => <li key={item.id} id={"notice-" + item.id} tabIndex={-1} className={"notice-x" + (!item.read ? " unread" : "") + (linked === item.id ? " linked" : "")}>
              <span className="notice-x-icon" aria-hidden="true"><Bell size={18} /></span>
              <div className="notice-x-body">
                <div className="notice-x-head"><h2>{renderNoticeRow(item, locale, item.orderId ? titleOf(state.orders.find(order => order.id === item.orderId)?.product) : undefined).title}</h2>{!item.read && <span className="notice-x-new">{c.newBadge}</span>}</div>
                <p>{renderNoticeRow(item, locale, item.orderId ? titleOf(state.orders.find(order => order.id === item.orderId)?.product) : undefined).message}</p>
                <div className="notice-x-foot"><time dateTime={new Date(item.at).toISOString()}>{formatDateTime(item.at, locale)}</time>{item.orderId && (noticeTarget(item)?.kind === "parcel"
                  ? <Link className="order-x-link" href={parcelPath(item.orderId)}>{c.openParcel}<ArrowRight size={14} aria-hidden="true" /></Link>
                  : <Link className="order-x-link" href={"/orders#" + item.orderId}>{c.openOrder} {item.orderId}<ArrowRight size={14} aria-hidden="true" /></Link>)}</div>
                {history.length > 0 && <details className="notice-x-history"><summary>{c.more(history.length)}</summary><ol>{history.map(previous => <li key={previous.id} id={"notice-" + previous.id} tabIndex={-1} className={linked === previous.id ? "linked" : undefined}><b>{renderNotification(previous, locale).title}</b><p>{renderNotification(previous, locale).message}</p><time dateTime={new Date(previous.at).toISOString()}>{formatDateTime(previous.at, locale)}</time></li>)}</ol></details>}
              </div>
            </li>)}
          </ul>}
        </>
      )}
      {ready && <details className="notice-settings"><summary>{c.settings}</summary><TelegramSettingsRow locale={locale} /><PushSettingsRow locale={locale} /><CommunicationPanel key={`${state.communication.emailEnabled}-${state.communication.smsEnabled}-${state.communication.email}-${state.communication.phone}-${state.communication.language}`} value={state.communication} email={user?.email ?? ""} phone={state.deliveryProfile?.phone ?? ""} save={(value) => act({ type: "communication-save", value })} /></details>}
      {ready && user?.operator && (
        <section className="message-log-section">
          <div className="section-heading"><h2>Журнал внешних сообщений</h2><span>{state.messageDeliveries.length} подготовлено</span></div>
          {!state.messageDeliveries.length ? <div className="surface message-log-empty"><Mail size={24} /><div><h3>{locale==='ru'?'Сообщений пока нет':isUzbek(locale)?uzText(locale, 'Hozircha xabarlar yo‘q'):'No messages yet'}</h3><p>{locale==='ru'?'Настройки email и SMS можно сохранить, но отправка не подключена.':isUzbek(locale)?uzText(locale, 'Email va SMS sozlamalarini saqlash mumkin, lekin yuborish ulanmagan.'):'Email and SMS preferences can be saved, but delivery is not connected.'}</p></div></div> : <div className="surface message-log">{state.messageDeliveries.map((item) => <article key={item.id}><span className="message-channel">{item.channel === "email" ? <Mail size={18} /> : <MessageSquareText size={18} />}{item.channel.toUpperCase()}</span><div><b>{item.title}</b><p>{item.orderId ? `${item.orderId} · ` : ""}{item.destination}</p></div><span className="status-badge">{locale==='ru'?'Не отправлено':isUzbek(locale)?uzText(locale, 'Yuborilmadi'):'Not sent'}</span><time>{formatDateTime(item.at, locale)}</time></article>)}</div>}
        </section>
      )}
    </div>
  );
}

export function BalanceView() {
  const { state, ready, error } = useMarket();
  const locale = state.communication.language as Locale;
  const c = balanceCopy[locale];
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  // Unpaid requests reserve nothing yet; older orders without a payment record still count.
  const reserved = state.orders.filter((o) => !o.cancelled && !o.settlement && o.payment?.status !== "pending").reduce((s, o) => s + o.quote.reserve, 0);
  // Only the lines that move the balance: a demo payment mark or an extra charge is not a "−" from it.
  const entries = [...balanceEntries(state)].reverse();
  return (
    <div className="wallet-page">
      <header className="orders-head"><div><h1>{c.title}</h1></div></header>
      {!ready ? (
        error
          ? <section className="basket-empty"><span className="basket-empty-icon" aria-hidden="true"><Wallet size={28} /></span><h2>{c.signin.title}</h2><p>{c.signin.text}</p><div className="basket-empty-actions"><Link className="btn primary" href="/login?return_to=%2Fbalance">{c.signin.action}<ArrowRight size={18} aria-hidden="true" /></Link></div></section>
          : <LoadingCards label={c.loading} />
      ) : <>
        <div className="wallet-grid">
          <section className="wallet-card" aria-labelledby="wallet-label">
            <p id="wallet-label" className="order-x-eyebrow"><Wallet size={16} aria-hidden="true" />{c.label}<InfoTip locale={locale}>{c.note}</InfoTip></p>
            <strong className="wallet-amount">{formatSum(balanceOf(state), locale)}</strong>
            <p className="wallet-note tip-text">{c.note}</p>
            <div className="wallet-actions">
              <Link href="/order-by-link" className="btn primary">{c.spend}<ArrowRight size={18} aria-hidden="true" /></Link>
              <button type="button" className="btn secondary" onClick={() => setWithdrawOpen(true)}>{c.withdraw}</button>
            </div>
          </section>
          <section className="cabinet-card wallet-reserve" aria-labelledby="wallet-reserve-title">
            <h2 id="wallet-reserve-title"><ShieldCheck size={18} aria-hidden="true" />{c.reserve}<InfoTip locale={locale}>{c.reserveText}</InfoTip></h2>
            <strong>{formatSum(reserved, locale)}</strong>
            <p className="tip-text">{c.reserveText}</p>
            <Link href="/orders" className="cabinet-link">{c.orders}<ArrowRight size={16} aria-hidden="true" /></Link>
          </section>
        </div>
        <section className="cabinet-card wallet-history" aria-labelledby="wallet-history-title">
          <div className="cabinet-card-head"><h2 id="wallet-history-title">{c.history}</h2>{entries.length > 0 && <span className="cabinet-muted">{c.operations(entries.length)}</span>}</div>
          {!entries.length ? <div className="wallet-empty"><b>{c.emptyTitle}</b><p>{c.emptyText}</p></div> : <ul className="wallet-entries">{entries.map(entry => {
            const positive = entry.credit === "customer-credit";
            return <li key={entry.id}>
              <span className={"wallet-entry-icon" + (positive ? " credit" : "")} aria-hidden="true">{positive ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}</span>
              <div><b>{localizeLegacyStoredCopy(entry.description, locale)}</b><small>{formatDateTime(entry.at, locale)}{entry.orderId && <> · <Link href={"/orders#" + entry.orderId}>{c.order} {entry.orderId}</Link></>}</small></div>
              <strong className={positive ? "credit" : ""}>{positive ? "+" : "−"}{formatSum(entry.amount, locale)}</strong>
            </li>;
          })}</ul>}
        </section>
        <p className="wallet-notice"><Info size={16} aria-hidden="true" />{c.notice}</p>
      </>}
      <Modal open={withdrawOpen} onClose={() => setWithdrawOpen(false)} title={c.withdrawTitle} description={c.withdrawText} locale={locale}>
        <button type="button" className="btn primary full" onClick={() => setWithdrawOpen(false)}>{c.close}</button>
      </Modal>
    </div>
  );
}
