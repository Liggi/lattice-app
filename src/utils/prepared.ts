import type Database from 'better-sqlite3';

const statements = new WeakMap<Database.Database, Map<string, Database.Statement>>();

/**
 * The statement for `sql`, compiled once per database. Compiling cost more
 * than running for the small lookups the sidebar's status repeats for every
 * project and worker (27 Dec 2026). For `get` and `all` only: a statement
 * being iterated can't be run again until that ends. `sql` is kept for good,
 * so it holds placeholders, never values.
 */
export function prepared(db: Database.Database, sql: string): Database.Statement {
  let bySql = statements.get(db);
  if (!bySql) statements.set(db, bySql = new Map<string, Database.Statement>());
  let statement = bySql.get(sql);
  if (!statement) bySql.set(sql, statement = db.prepare(sql));
  return statement;
}
