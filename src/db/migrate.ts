import type { Database } from "bun:sqlite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { createLogger } from "../utils/logger";
import { getDb } from "./connection";

const logger = createLogger("db/migrate");

export interface MigrationFile {
  version: string;
  filename: string;
  fullPath: string;
  sql: string;
}

export interface MigrateOptions {
  dbPath?: string;
  migrationsDir?: string;
  dryRun?: boolean;
  toVersion?: string | null;
}

export interface MigrateResult {
  applied: string[];
  skipped: string[];
  planned: string[];
  dryRun: boolean;
}

const DEFAULT_MIGRATIONS_DIR = "./migrations";

function parseVersion(filename: string): string {
  const match = filename.match(/^(\d+)/);
  if (!match) {
    throw new Error(
      `Migration filename must start with a numeric version: ${filename}`,
    );
  }
  return match[1];
}

export function loadMigrations(
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): MigrationFile[] {
  const dirAbs = resolve(migrationsDir);
  const entries = readdirSync(dirAbs)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  return entries.map((filename) => {
    const fullPath = join(dirAbs, filename);
    const sql = readFileSync(fullPath, "utf8");
    return {
      version: parseVersion(filename),
      filename,
      fullPath,
      sql,
    };
  });
}

function ensureMigrationsTable(db: Database): void {
  db.run(
    `CREATE TABLE IF NOT EXISTS _schema_migrations (
       version    TEXT PRIMARY KEY,
       applied_at TEXT NOT NULL
     )`,
  );
}

function getAppliedVersions(db: Database): Set<string> {
  ensureMigrationsTable(db);
  const rows = db
    .query<{ version: string }, []>("SELECT version FROM _schema_migrations")
    .all();
  return new Set(rows.map((r) => r.version));
}

function compareVersions(a: string, b: string): number {
  const an = Number.parseInt(a, 10);
  const bn = Number.parseInt(b, 10);
  if (an === bn) return a.localeCompare(b);
  return an - bn;
}

function normalizeTargetVersion(toVersion?: string | null): string | null {
  if (toVersion == null) return null;
  const cleaned = toVersion.replace(/^v/i, "");
  if (!/^\d+$/.test(cleaned)) {
    throw new Error(
      `Invalid --to value: ${toVersion} (expected vN or numeric)`,
    );
  }
  return cleaned;
}

const DEFAULT_DB_PATH = "./runs/index.db";

function readAppliedVersionsForDryRun(dbPath: string): Set<string> {
  if (!existsSync(dbPath)) return new Set();

  const db = getDb(dbPath);
  const tableExists = db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='_schema_migrations'",
    )
    .get();
  if (!tableExists) return new Set();

  const rows = db
    .query<{ version: string }, []>("SELECT version FROM _schema_migrations")
    .all();
  return new Set(rows.map((r) => r.version));
}

export function migrate(options: MigrateOptions = {}): MigrateResult {
  const dryRun = options.dryRun === true;
  const target = normalizeTargetVersion(options.toVersion ?? null);
  const migrations = loadMigrations(options.migrationsDir);
  const dbPath = options.dbPath ?? DEFAULT_DB_PATH;

  const applied = dryRun
    ? readAppliedVersionsForDryRun(dbPath)
    : getAppliedVersions(getDb(dbPath));

  const result: MigrateResult = {
    applied: [],
    skipped: [],
    planned: [],
    dryRun,
  };

  for (const m of migrations) {
    if (target !== null && compareVersions(m.version, target) > 0) continue;
    if (applied.has(m.version)) {
      result.skipped.push(m.version);
      continue;
    }
    result.planned.push(m.version);

    if (dryRun) continue;

    const db = getDb(dbPath);
    const applyTx = db.transaction(() => {
      db.run(m.sql);
      db.run(
        "INSERT INTO _schema_migrations (version, applied_at) VALUES (?, ?)",
        [m.version, new Date().toISOString()],
      );
    });
    applyTx();
    result.applied.push(m.version);
  }

  return result;
}

interface ParsedArgs {
  dryRun: boolean;
  toVersion: string | null;
  dbPath: string | undefined;
  migrationsDir: string | undefined;
}

function parseArgs(argv: string[]): ParsedArgs {
  let dryRun = false;
  let toVersion: string | null = null;
  let dbPath: string | undefined;
  let migrationsDir: string | undefined;

  for (const arg of argv) {
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg.startsWith("--to=")) {
      toVersion = arg.slice("--to=".length);
    } else if (arg.startsWith("--db=")) {
      dbPath = arg.slice("--db=".length);
    } else if (arg.startsWith("--migrations=")) {
      migrationsDir = arg.slice("--migrations=".length);
    }
  }

  return { dryRun, toVersion, dbPath, migrationsDir };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const result = migrate({
    dbPath: args.dbPath,
    migrationsDir: args.migrationsDir,
    dryRun: args.dryRun,
    toVersion: args.toVersion,
  });

  if (result.dryRun) {
    if (result.planned.length === 0) {
      logger.info("dry-run: no migrations to apply (database is up to date)");
    } else {
      for (const v of result.planned) {
        logger.info({ version: v }, "dry-run: would apply migration");
      }
    }
    if (result.skipped.length > 0) {
      logger.info(
        { versions: result.skipped },
        "dry-run: skipped already-applied migrations",
      );
    }
    return;
  }

  if (result.applied.length === 0) {
    logger.info("migrate: database is up to date");
  } else {
    for (const v of result.applied) {
      logger.info({ version: v }, "migrate: applied migration");
    }
  }
  if (result.skipped.length > 0) {
    logger.info(
      { versions: result.skipped },
      "migrate: skipped already-applied migrations",
    );
  }
}

if (import.meta.main) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
