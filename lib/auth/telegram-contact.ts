const usernamePattern=/^[a-z0-9_]{4,32}$/i;

export function telegramPublicProfile(username:string|null|undefined) {
  return username&&usernamePattern.test(username) ? 'https://t.me/'+username : null;
}

export async function rememberTelegramContact(db:D1Database,subject:string,name:string,handle:unknown,at=Date.now()) {
  if (!/^tg:\d{1,20}$/.test(subject)) return;
  const username=typeof handle==='string'&&usernamePattern.test(handle)?handle:null;
  await db.prepare(`INSERT INTO market_telegram_contacts (subject,name,username,updated_at) VALUES (?,?,?,?)
    ON CONFLICT(subject) DO UPDATE SET name=excluded.name,username=excluded.username,updated_at=excluded.updated_at
    WHERE excluded.updated_at>=market_telegram_contacts.updated_at`)
    .bind(subject,name.trim().slice(0,120),username,at).run();
}

/** Telegram supplies both sources through signed authentication or private webhook updates. */
export async function verifiedTelegramProfile(db:D1Database,subject:string) {
  if (!/^tg:\d{1,20}$/.test(subject)) return null;
  const contact=await db.prepare('SELECT name,username FROM market_telegram_contacts WHERE subject=?')
    .bind(subject).first<{name:string;username:string|null}>();
  return contact ? {name:contact.name,username:telegramPublicProfile(contact.username)?contact.username:null} : null;
}
