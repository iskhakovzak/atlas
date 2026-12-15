'use client';
import { useRef, useState } from 'react';
import { ScanLine as ScanIcon, X, FileText, ShoppingBag, MessagesSquare, Plug } from 'lucide-react';
import { blankScan, lineCents, scanLines, totals, type ScanLine } from '@/lib/market/scan-draft';
import { useHomeCopy } from './home-sections';
import { useMarket } from '@/lib/market/store';
import { deliverySpeeds } from '@/lib/market/domain';
import { speedDaysRange, tariffRows } from '@/lib/market/home-facts';
import { formatUsd } from '@/lib/market/format';
import { courierAllowanceUsd } from '@/lib/market/customs';
import { uzText } from '@/lib/market/uz-cyrl';
import { orderLinkIn } from '@/lib/market/clipboard-link';

async function readScreenshot(file: File) {
  if (!['image/jpeg', 'image/webp', 'image/png'].includes(file.type) || file.size > 8_000_000) throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(2, 2400 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const { createWorker, PSM } = await import('tesseract.js');
    let timer: ReturnType<typeof setTimeout> | undefined;
    let fail: (error: unknown) => void = () => {};
    const failure = new Promise<never>((_, reject) => {
      fail = reject;
      timer = setTimeout(() => reject(Error('OCR timeout')), 45000);
    });
    const ready = createWorker('eng', 1, {
      workerPath: '/ocr/worker.min.js',
      workerBlobURL: false,
      corePath: '/ocr/',
      langPath: '/ocr/',
      gzip: false,
      errorHandler: (error) => fail(error),
    });
    try {
      return await Promise.race([
        ready.then(async (worker) => {
          await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
          return (await worker.recognize(canvas)).data.text;
        }),
        failure,
      ]);
    } finally {
      clearTimeout(timer);
      void ready.then((w) => w.terminate()).catch(() => {});
    }
  } finally {
    bitmap.close();
  }
}

export function ScanAssistant({ openOrder }: { openOrder: (line: ScanLine) => void }) {
  const { locale, c } = useHomeCopy();
  const { pricing } = useMarket();
  const t = (ru: string, uz: string, en: string) =>
    locale === 'ru' ? ru : locale === 'en' ? en : uzText(locale, uz);
  const modal = useRef<HTMLDialogElement>(null);
  const [tab, choose] = useState(0),
    [rows, set] = useState<ScanLine[]>([]),
    [text, setText] = useState(''),
    [busy, wait] = useState(false),
    [notice, say] = useState(''),
    [question, ask] = useState('');
  const tabs = [
    t('Заказ по скриншоту', 'Skrinshotdan buyurtma', 'Screenshot order'),
    t('Декларация', 'Deklaratsiya', 'Declaration'),
    t('Консультант', 'Yordam', 'Help'),
    t('Для ИИ', 'AI uchun', 'AI tools'),
  ];
  const icons = [ShoppingBag, FileText, MessagesSquare, Plug];
  const valid = rows.length > 0 && rows.every((r) => lineCents(r) > 0);
  const edit = (i: number, key: keyof ScanLine, value: string) => {
    set((old) => old.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
    say('');
  };
  const fromText = (s: string) => {
    const found = scanLines(s);
    if (found.length) set(found);
    say(
      found.length
        ? t(
            'Проверьте количество и цену за штуку.',
            'Miqdor va dona narxini tekshiring.',
            'Check the quantity and unit price.',
          )
        : t(
            'Не нашёл цены. Исправьте текст или добавьте строку вручную.',
            'Narx topilmadi. Matnni tuzating.',
            'No prices found. Edit the text or add a line.',
          ),
    );
  };
  const tariffs = tariffRows(pricing);
  const ranges = deliverySpeeds.flatMap((speed) => {
    const days = speedDaysRange(tariffs, speed);
    return days ? [c.tariffs.speeds[speed] + ' ' + c.tariffs.days(days.min, days.max)] : [];
  });
  const faq = [
    { q: c.faq.timesQuestion, a: ranges.length ? c.faq.timesKnown(ranges.join(', ')) : c.faq.timesUnknown },
    c.faq.items.prohibited,
    c.faq.items.customs(formatUsd(pricing.customsAllowanceUsd ?? courierAllowanceUsd, locale)),
    c.faq.items.weight,
    c.faq.items.returns,
    c.faq.items.account,
  ];
  const words = question
    .toLowerCase()
    .split(/[^\p{L}\d]+/u)
    .filter((x) => x.length > 2);
  const matches = faq.filter(
    (f) => !words.length || words.some((w) => (f.q + ' ' + f.a).toLowerCase().includes(w.slice(0, 5))),
  );
  return (
    <>
      <button type="button" className="scan-launch" onClick={() => modal.current?.showModal()}>
        <ScanIcon size={21} />
        {tabs[0]} · {tabs[1]}
      </button>
      <dialog ref={modal} className="scan-box" aria-labelledby="scan-title" onClose={() => say('')}>
        <div className="scan-head">
          <strong id="scan-title">Atlas · {t('Помощник', 'Yordamchi', 'Assistant')}</strong>
          <button
            type="button"
            aria-label={t('Закрыть', 'Yopish', 'Close')}
            onClick={() => modal.current?.close()}
          >
            <X />
          </button>
        </div>
        <div className="scan-tabs">
          {tabs.map((label, i) => {
            const Icon = icons[i];
            return (
              <button
                type="button"
                key={label}
                aria-pressed={i === tab}
                onClick={() => {
                  choose(i);
                  say('');
                }}
              >
                <Icon size={18} />
                {label}
              </button>
            );
          })}
        </div>
        {tab < 2 && (
          <>
            <h2>{tab ? t('Черновик декларации', 'Deklaratsiya qoralamasi', 'Declaration draft') : tabs[0]}</h2>
            <p>
              {t(
                'Выберите скриншот на английском. Фото обрабатывается на устройстве. Обрежьте личные данные.',
                'Inglizcha skrinshot tanlang. Rasm qurilmada o‘qiladi. Shaxsiy ma’lumotlarni kesib tashlang.',
                'Choose a screenshot in English. Processing stays on this device. Crop out personal details.',
              )}
            </p>
            <label className="scan-upload">
              <ScanIcon />
              {busy
                ? t('Распознаём…', 'O‘qilmoqda…', 'Reading…')
                : rows.length
                  ? t('Заменить скриншот', 'Rasmni almashtirish', 'Replace screenshot')
                  : t('Выбрать скриншот', 'Skrinshot tanlash', 'Choose screenshot')}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={busy}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  e.target.value = '';
                  wait(true);
                  say('');
                  try {
                    const s = await readScreenshot(f);
                    setText(s);
                    fromText(s);
                  } catch {
                    say(
                      t(
                        'Не удалось прочитать файл. Используйте PNG, JPG или WebP до 8 МБ или вставьте текст.',
                        'Fayl o‘qilmadi. Matn kiriting.',
                        'Could not read file. Try PNG, JPG or WebP up to 8 MB or paste text.',
                      ),
                    );
                  } finally {
                    wait(false);
                  }
                }}
              />
            </label>
            {rows.length > 0 && (
              <p className="scan-warning">
                {t(
                  'Новый скриншот или повторный разбор текста заменит строки. Максимум 30 позиций.',
                  'Yangi rasm yoki matn satrlarni almashtiradi. 30 tagacha.',
                  'A new scan or re-reading the text replaces these lines. Up to 30 items.',
                )}
              </p>
            )}
            <details>
              <summary>{t('Вставить или проверить текст', 'Matnni tekshirish', 'Paste or review text')}</summary>
              <textarea
                aria-label={t('Текст', 'Matn', 'Text')}
                value={text}
                maxLength={15000}
                onChange={(e) => setText(e.target.value)}
                placeholder="Cotton T-shirt x2 $14.80"
              />
              <button type="button" disabled={!text.trim() || busy} onClick={() => fromText(text)}>
                {t('Разобрать текст', 'Matnni o‘qish', 'Read text')}
              </button>
            </details>
            <p role="status">{notice}</p>
            <fieldset disabled={busy} className="scan-rows">
              {rows.map((r, i) => (
                <div className="scan-line" key={i}>
                  <div className="scan-subtotal">
                    <span>№ {i + 1}</span>
                    {lineCents(r) > 0 && <strong>{totals([r])}</strong>}
                  </div>
                  <label>
                    {t('Наименование', 'Nomi', 'Description')}
                    <input value={r.name} maxLength={150} onChange={(e) => edit(i, 'name', e.target.value)} />
                  </label>
                  <label>
                    {t('Шт.', 'Dona', 'Qty')}
                    <input
                      inputMode="numeric"
                      maxLength={2}
                      value={r.qty}
                      onChange={(e) => edit(i, 'qty', e.target.value)}
                    />
                  </label>
                  <label>
                    {t('За штуку', 'Narx', 'Unit price')}
                    <input
                      inputMode="decimal"
                      value={r.amount}
                      onChange={(e) => edit(i, 'amount', e.target.value)}
                    />
                  </label>
                  <label>
                    {t('Валюта', 'Valyuta', 'Currency')}
                    <select value={r.currency} onChange={(e) => edit(i, 'currency', e.target.value)}>
                      {['USD', 'EUR', 'GBP'].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    aria-label={t('Убрать', 'Olib tashlash', 'Remove') + ' ' + (i + 1)}
                    onClick={() => set(rows.filter((_, j) => i !== j))}
                  >
                    <X size={17} />
                  </button>
                  {!tab && (
                    <>
                      <input
                        aria-label={t('Ссылка на товар', 'Mahsulot havolasi', 'Product link')}
                        type="url"
                        placeholder="https://…"
                        value={r.url}
                        onChange={(e) => edit(i, 'url', e.target.value)}
                      />
                      <button
                        type="button"
                        disabled={!lineCents(r) || Number(r.qty) > 10 || !orderLinkIn(r.url) || busy}
                        onClick={() => {
                          modal.current?.close();
                          openOrder(r);
                        }}
                      >
                        {t('Проверить по ссылке', 'Havolani tekshirish', 'Check product link')}
                      </button>
                    </>
                  )}
                </div>
              ))}
            </fieldset>
            <button type="button" disabled={busy || rows.length >= 30} onClick={() => set([...rows, blankScan()])}>
              + {t('Добавить товар', 'Mahsulot qo‘shish', 'Add item')}
            </button>
            {rows.length > 0 && (
              <div className="scan-total">
                {valid ? totals(rows) : t('Заполните все строки', 'Satrlarni to‘ldiring', 'Complete all lines')}
              </div>
            )}
            <p>
              {tab
                ? t(
                    'Проверьте описание и суммы по чеку. Этот черновик никуда не отправляется.',
                    'Chek bilan solishtiring. Qoralama yuborilmaydi.',
                    'Check the receipt. This draft is not submitted.',
                  )
                : t(
                    'Добавьте ссылку для проверки товара (до 10 шт.). Если магазин не ответит, используем черновик. Заказ подтверждаете вы.',
                    'Tekshirish uchun havola kiriting. Buyurtmani o‘zingiz tasdiqlaysiz.',
                    'Add the product link for verification. If unavailable, we use your draft. You confirm the order.',
                  )}
            </p>
            {!tab && valid && (
              <div className="scan-help">
                <p>
                  {t(
                    'Нет ссылки? Скопируйте список и передайте его поддержке для поиска товара.',
                    'Havola yo‘qmi? Ro‘yxatni ko‘chirib yordam xizmatiga yuboring.',
                    'No link? Copy the list and send it to support for help finding the product.',
                  )}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        rows.map((r) => r.name + ' × ' + r.qty + ' @ ' + r.amount + ' ' + r.currency).join('\n'),
                      );
                      say(t('Список скопирован', 'Nusxalandi', 'List copied'));
                    } catch {
                      say(
                        t(
                          'Скачайте список во вкладке «Декларация».',
                          'Deklaratsiyani yuklab oling.',
                          'Download the draft on the Declaration tab.',
                        ),
                      );
                    }
                  }}
                >
                  {t('Скопировать список', 'Nusxalash', 'Copy list')}
                </button>
                <a href="/support" target="_blank" rel="noopener noreferrer">
                  {t('Поддержка', 'Yordam', 'Support')}
                </a>
              </div>
            )}
            {tab === 1 && (
              <button
                type="button"
                className="scan-primary"
                disabled={!valid || busy}
                onClick={() => {
                  const file = new Blob(
                    [
                      t('Черновик декларации', 'Deklaratsiya qoralamasi', 'Declaration draft') +
                        '\n' +
                        rows
                          .map(
                            (r) =>
                              r.name + ' × ' + r.qty + ' @ ' + r.amount + ' ' + r.currency + ' = ' + totals([r]),
                          )
                          .join('\n') +
                        '\n\n' +
                        totals(rows),
                    ],
                    { type: 'text/plain;charset=utf-8' },
                  );
                  const a = document.createElement('a');
                  a.download = 'atlas-draft.txt';
                  a.href = URL.createObjectURL(file);
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
                }}
              >
                {t('Скачать черновик', 'Qoralamani yuklash', 'Download draft')}
              </button>
            )}
          </>
        )}
        {tab === 2 && (
          <>
            <h2>{t('Ответы Atlas', 'Atlas javoblari', 'Atlas answers')}</h2>
            <input
              placeholder={t('Что вас интересует?', 'Savolingiz', 'Ask a question')}
              value={question}
              onChange={(e) => ask(e.target.value)}
            />
            {!matches.length && (
              <p>
                {t(
                  'Пока нет готового ответа. Уточните вопрос или напишите в поддержку.',
                  'Savolni aniqlashtiring yoki yordam xizmatiga yozing.',
                  'Try another question or contact support.',
                )}
              </p>
            )}
            {matches.map((f) => (
              <details key={f.q} open={!!question}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
            <a href="/support">{t('Написать в поддержку', 'Yordamga yozish', 'Contact support')}</a>
          </>
        )}
        {tab === 3 && (
          <>
            <h2>MCP · Atlas</h2>
            <p>
              {t(
                'Для совместимых ИИ-клиентов. Расчёт итогов черновика по тексту, без доступа к аккаунту или заказам.',
                'Matn asosida summani hisoblash. Hisobga kirish yo‘q.',
                'Calculate draft totals from text in a compatible client. No account or order access.',
              )}
            </p>
            <code>{typeof window === 'undefined' ? '' : window.location.origin}/api/mcp</code>
          </>
        )}
      </dialog>
    </>
  );
}
