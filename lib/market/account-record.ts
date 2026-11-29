import {blank} from './domain';

export function insertAccountIfMissing(db:D1Database,user:{userId:string;displayName:string},at:number) {
  return db.prepare('INSERT OR IGNORE INTO market_accounts (user_id,name,state,revision,created_at,updated_at) VALUES (?,?,?,0,?,?)')
    .bind(user.userId,user.displayName,JSON.stringify(blank()),at,at);
}
