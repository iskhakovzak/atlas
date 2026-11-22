/** Customer history kept separately from the account revision. Only successful business actions are recorded. */
export function trackedCartEvent(type:string) {
  switch(type) {
    case 'cart-add':
    case 'cart-add-many':
    case 'cart-restore': return 'cart-add';
    case 'cart-remove': return 'cart-remove';
    case 'cart-quantity': return 'cart-quantity';
    case 'cart-check': return 'cart-check';
    case 'contact-profile': return 'contact-profile';
    default: return null;
  }
}

export async function customerEvent(db:D1Database,accountId:string,kind:string,reference:string|null,at:number) {
  await db.prepare('INSERT INTO market_customer_activity (id,account_id,kind,reference,created_at) VALUES (?,?,?,?,?)')
    .bind(crypto.randomUUID(),accountId,kind,reference,at).run();
}

export async function customerActivity(db:D1Database,accountId:string) {
  const {results}=await db.prepare('SELECT id,kind,reference,created_at AS at FROM market_customer_activity WHERE account_id=? ORDER BY created_at DESC,id DESC LIMIT 60')
    .bind(accountId).all<{id:string;kind:string;reference:string|null;at:number}>();
  return results;
}
