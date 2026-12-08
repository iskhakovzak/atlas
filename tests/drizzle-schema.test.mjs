import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {memoryD1} from './support/route-harness.mjs';

// `npm run db:generate` diffs db/schema.ts against the newest drizzle/meta snapshot. Since 8 December 2026 both match
// the database the SQL migrations build; this keeps it so, otherwise a generated migration would create tables again.
const help = 'db/schema.ts and drizzle/meta must describe every SQL migration: update db/schema.ts, run `npm run db:generate -- --name=<migration>` and put hand-written SQL into the generated file (ARCHITECTURE.md, 8 December 2026).';
const folder = new URL('../drizzle/', import.meta.url), meta = new URL('meta/', folder);
const migrations = readdirSync(folder).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort();
const journal = JSON.parse(readFileSync(new URL('_journal.json', meta), 'utf8'));
const latest = readdirSync(meta).filter(name => /^\d{4}_snapshot\.json$/.test(name)).sort().at(-1);
const snapshot = JSON.parse(readFileSync(new URL(latest, meta), 'utf8'));

const words = value => String(value).toLowerCase().replace(/[`"]/g, '').replace(/\s+/g, ' ').trim();

function database() {
  const {sqlite} = memoryD1();
  const tables = {};
  for (const {name, sql} of sqlite.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) {
    const quoted = JSON.stringify(name);
    const columns = sqlite.prepare(`PRAGMA table_info(${quoted})`).all();
    const indexes = sqlite.prepare(`PRAGMA index_list(${quoted})`).all().map(index => ({
      name: index.name, unique: Boolean(index.unique), auto: index.name.startsWith('sqlite_autoindex'),
      columns: sqlite.prepare(`PRAGMA index_xinfo(${JSON.stringify(index.name)})`).all().filter(column => column.key).map(column => column.name + (column.desc ? ' desc' : '')),
      where: words((sqlite.prepare('SELECT sql FROM sqlite_master WHERE name=?').get(index.name)?.sql ?? '').split(/\bwhere\b/i)[1] ?? ''),
    }));
    const foreignKeys = sqlite.prepare(`PRAGMA foreign_key_list(${quoted})`).all().map(key => `${key.from}>${key.table}.${key.to} ${words(key.on_delete)}`).sort();
    tables[name] = {columns, indexes, foreignKeys, checks: (sql.match(/\bCHECK\s*\(/gi) ?? []).length};
  }
  sqlite.close();
  return tables;
}

test('every SQL migration is in the drizzle journal, in order', () => {
  assert.deepEqual(journal.entries.map(entry => entry.tag + '.sql'), migrations, help);
  journal.entries.forEach((entry, index) => assert.equal(entry.idx, index));
});

test('the newest drizzle snapshot matches the database the migrations build', () => {
  const actual = database(), expected = snapshot.tables;
  assert.deepEqual(Object.keys(expected).sort(), Object.keys(actual).sort(), help);
  for (const [name, table] of Object.entries(expected)) {
    const real = actual[name], where = `${name}: ${help}`;
    const composite = Object.values(table.compositePrimaryKeys ?? {}).flatMap(key => key.columns);
    assert.deepEqual(real.columns.map(column => column.name).sort(), Object.keys(table.columns).sort(), where);
    for (const column of real.columns) {
      const described = table.columns[column.name];
      assert.equal(words(column.type), words(described.type), `${name}.${column.name} type. ${help}`);
      // A hand-written TEXT PRIMARY KEY allows NULL in SQLite; drizzle always marks a key NOT NULL.
      assert.equal(Boolean(column.notnull || column.pk), described.notNull, `${name}.${column.name} NOT NULL. ${help}`);
      assert.equal(column.pk > 0, described.primaryKey || composite.includes(column.name), `${name}.${column.name} primary key. ${help}`);
      assert.equal(column.dflt_value === null ? undefined : words(column.dflt_value), described.default === undefined ? undefined : words(described.default), `${name}.${column.name} default. ${help}`);
    }
    const named = real.indexes.filter(index => !index.auto);
    const describedIndexes = Object.values(table.indexes ?? {});
    // A UNIQUE constraint written in CREATE TABLE is the autoindex SQLite made for it; drizzle describes it as a unique index.
    const constraints = real.indexes.filter(index => index.auto && index.unique && !index.columns.every(column => real.columns.find(item => item.name === column)?.pk));
    assert.deepEqual(named.map(index => index.name).sort(), describedIndexes.filter(index => !constraints.some(item => item.columns.join() === index.columns.map(words).join() && index.isUnique)).map(index => index.name).sort(), where);
    for (const index of named) {
      const described = table.indexes[index.name];
      assert.deepEqual(index.columns, described.columns.map(words), `${index.name} columns. ${help}`);
      assert.equal(index.unique, described.isUnique, `${index.name} uniqueness. ${help}`);
      assert.equal(index.where, words(described.where ?? ''), `${index.name} condition. ${help}`);
    }
    for (const constraint of constraints) assert.ok(describedIndexes.some(index => index.isUnique && index.columns.map(words).join() === constraint.columns.join()), `${name} UNIQUE(${constraint.columns}). ${help}`);
    const keys = Object.values(table.foreignKeys ?? {}).map(key => `${key.columnsFrom.join()}>${key.tableTo}.${key.columnsTo.join()} ${words(key.onDelete)}`).sort();
    assert.deepEqual(real.foreignKeys, keys, `${name} foreign keys. ${help}`);
    assert.equal(real.checks, Object.keys(table.checkConstraints ?? {}).length, `${name} CHECK constraints. ${help}`);
  }
});
