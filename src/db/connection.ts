import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { createLogger } from "../utils/logger";

const logger = createLogger("db/connection");

const DEFAULT_DB_PATH = "./runs/index.db";

const cache = new Map<string, Database>();

export function getDb(dbPath: string = DEFAULT_DB_PATH): Database {
  const cached = cache.get(dbPath);
  if (cached) return cached;

  mkdirSync(dirname(dbPath), { recursive: true });

  const db = new Database(dbPath, { create: true });
  db.run("PRAGMA journal_mode=WAL");
  db.run("PRAGMA synchronous=NORMAL");
  db.run("PRAGMA foreign_keys=ON");

  cache.set(dbPath, db);
  return db;
}

export function closeDb(dbPath: string = DEFAULT_DB_PATH): void {
  const db = cache.get(dbPath);
  if (!db) return;
  db.close();
  cache.delete(dbPath);
}

export function resetDbCache(): void {
  for (const db of cache.values()) {
    try {
      db.close();
    } catch (err) {
      logger.warn({ err }, "Failed to close db");
    }
  }
  cache.clear();
}
