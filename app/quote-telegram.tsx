'use client';

import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { telegramHelpUrl, telegramQuoteUrl } from '@/lib/market/telegram-commerce';

type Tx = (ru: string, uz: string, en: string) => string;

/**
 * "Count it with an operator" (owner, 11.12.2026): the link the site could not price is registered once
 * (app/api/import/quote/route.ts), so the bot link carries it to the operator; opening the bot hands it over
 * (lib/market/telegram-menu-server.ts). If that registration fails, the bot's help chat is the way. Without a bot: null.
 */
export function useTelegramQuote(source: string, wanted: boolean, bot: string | null | undefined, lang: string): string | null {
  const [quote, setQuote] = useState<{ source: string; href: string } | null>(null);
  const help = telegramHelpUrl(bot, lang);
  const want = wanted && Boolean(source) && Boolean(help);
  useEffect(() => {
    if (!want || quote?.source === source) return;
    const controller = new AbortController();
    void fetch('/api/import/quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: source }), signal: controller.signal })
      .then(async (response) => {
        const data: { id?: unknown } = response.ok ? await response.json() : {};
        return typeof data.id === 'string' ? telegramQuoteUrl(bot, data.id) : null;
      })
      .catch(() => null)
      .then((href) => {
        const target = href ?? help;
        if (!controller.signal.aborted && target) setQuote({ source, href: target });
      });
    return () => controller.abort();
  }, [want, quote?.source, source, bot, help]);
  return want && quote?.source === source ? quote.href : null;
}

/** The first way out of a failed calculation: the operator prices it in Telegram; entering it oneself comes second. */
export function QuoteViaTelegram({ href, tx }: { href: string; tx: Tx }) {
  return <div className="lo-quote">
    <a className="btn primary lo-quote-btn" href={href} target="_blank" rel="noopener noreferrer">
      <MessageCircle size={18} aria-hidden="true" />{tx('Посчитать с оператором в Telegram', 'Telegramda operator bilan hisoblash', 'Get a quote from an operator on Telegram')}
    </a>
    <p>{tx('Оператор посчитает стоимость с доставкой до Ташкента и напишет вам — днём обычно за 15 минут.',
      'Operator Toshkentgacha yetkazish bilan narxni hisoblab, sizga yozadi — kunduzi odatda 15 daqiqada.',
      'An operator prices it with delivery to Tashkent and messages you — usually within 15 minutes during the day.')}</p>
  </div>;
}
