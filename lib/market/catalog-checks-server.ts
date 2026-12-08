import {database} from './server.ts';
import {catalogCheckOf,catalogCheckSchema,type CatalogCheck} from './catalog-checks.ts';
import type {CatalogDocument} from './catalog-editor.ts';

// Check records of catalog cards (migration 0029); see lib/market/catalog-checks.ts.
const missingTable=(error:unknown)=>/no such table/i.test(String((error as Error)?.message??error));

/** Every stored check record; none before migration 0029. */
export async function readCatalogChecks(db=database()):Promise<Map<string,CatalogCheck>>{
  let rows:{entry_id:string;state:string}[];
  try{rows=(await db.prepare('SELECT entry_id,state FROM market_catalog_checks').all<{entry_id:string;state:string}>()).results??[]}
  catch(error){if(missingTable(error))return new Map();throw error}
  const checks=new Map<string,CatalogCheck>();
  for(const row of rows){
    try{const parsed=catalogCheckSchema.safeParse(JSON.parse(row.state));if(parsed.success)checks.set(row.entry_id,parsed.data)}
    catch{/* an unreadable record is skipped; the next check writes it again */}
  }
  return checks;
}

/** Store the check records of these cards; a record never replaces a newer one. */
export async function saveCatalogChecks(document:Readonly<CatalogDocument>,ids:Iterable<string>,db=database()){
  const entries=new Map(document.entries.map(entry=>[entry.id,entry]));
  const statements=[...new Set(ids)].flatMap(id=>{
    const entry=entries.get(id),check=entry&&catalogCheckOf(entry);
    if(!check)return [];
    return [db.prepare('INSERT INTO market_catalog_checks (entry_id,state,checked_at) VALUES (?,?,?) ON CONFLICT(entry_id) DO UPDATE SET state=excluded.state,checked_at=excluded.checked_at WHERE excluded.checked_at>=market_catalog_checks.checked_at')
      .bind(id,JSON.stringify(check),check.refresh.lastAttemptAt??0)];
  });
  for(let start=0;start<statements.length;start+=50)await db.batch(statements.slice(start,start+50));
}

/** Records of cards the catalog no longer has. */
export async function pruneCatalogChecks(document:Readonly<CatalogDocument>,db=database()){
  const present=new Set(document.entries.map(entry=>entry.id));
  const rows=(await db.prepare('SELECT entry_id FROM market_catalog_checks').all<{entry_id:string}>()).results??[];
  const gone=rows.map(row=>row.entry_id).filter(id=>!present.has(id));
  for(let start=0;start<gone.length;start+=80){
    const group=gone.slice(start,start+80);
    await db.prepare(`DELETE FROM market_catalog_checks WHERE entry_id IN (${group.map(()=>'?').join(',')})`).bind(...group).run();
  }
  return gone.length;
}
