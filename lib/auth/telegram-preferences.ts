import {isBotLanguage, telegramMenuVersion, type BotLanguage} from './telegram-bot.ts';

export type TelegramPreference = {language:BotLanguage;menu_language:BotLanguage|null;menu_version:number;revision:number};

export const telegramMenuNeedsSync=(preference:TelegramPreference) =>
  preference.menu_language!==preference.language || preference.menu_version!==telegramMenuVersion;

export async function telegramPreference(db:D1Database,subject:string) {
  const row=await db.prepare('SELECT language,menu_language,menu_version,revision FROM market_telegram_preferences WHERE subject=?')
    .bind(subject).first<TelegramPreference>();
  return row && isBotLanguage(row.language) ? row : null;
}

export async function saveTelegramLanguage(db:D1Database,subject:string,language:BotLanguage) {
  await db.prepare(`INSERT INTO market_telegram_preferences (subject,language) VALUES (?,?)
    ON CONFLICT(subject) DO UPDATE SET language=excluded.language,menu_language=NULL,revision=revision+1
    WHERE language<>excluded.language`).bind(subject,language).run();
}

export async function markTelegramMenuLanguage(db:D1Database,subject:string,preference:TelegramPreference) {
  const result=await db.prepare('UPDATE market_telegram_preferences SET menu_language=language,menu_version=? WHERE subject=? AND revision=? AND language=?')
    .bind(telegramMenuVersion,subject,preference.revision,preference.language).run();
  return Boolean(result.meta.changes);
}
