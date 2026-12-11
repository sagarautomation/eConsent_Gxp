import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.ts';
import { applySqliteSchemaAndTriggers } from './triggers.ts';

export interface DbInstance {
  sqlite: Database.Database;
  db: BetterSQLite3Database<typeof schema>;
}

export function createDbConnection(dbFilePath?: string): DbInstance {
  const envDbPath = process.env.DB_PATH?.trim();
  const targetPath = dbFilePath || (envDbPath ? envDbPath : './data/econsent.db');
  if (targetPath !== ':memory:') {
    const dir = path.dirname(path.resolve(targetPath));
    fs.mkdirSync(dir, { recursive: true });
  }
  const sqlite = new Database(targetPath);
  if (targetPath !== ':memory:') {
    sqlite.pragma('journal_mode = WAL');
  }
  sqlite.pragma('foreign_keys = ON');
  applySqliteSchemaAndTriggers(sqlite);
  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}
