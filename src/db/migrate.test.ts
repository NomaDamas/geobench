import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { closeDb, getDb, resetDbCache } from "./connection";
import { migrate } from "./migrate";

const MIGRATIONS_DIR = "./migrations";

let workDir: string;
let dbPath: string;

beforeEach(() => {
  resetDbCache();
  workDir = mkdtempSync(join(tmpdir(), "geobench-migrate-"));
  dbPath = join(workDir, "runs", "index.db");
});

afterEach(() => {
  closeDb(dbPath);
  resetDbCache();
  rmSync(workDir, { recursive: true, force: true });
});

describe("migrate", () => {
  it("creates a fresh database with all tables and WAL mode", () => {
    const result = migrate({ dbPath, migrationsDir: MIGRATIONS_DIR });

    expect(result.applied).toEqual(["0001", "0002", "0003", "0004"]);
    expect(result.skipped).toEqual([]);
    expect(existsSync(dbPath)).toBe(true);

    const db = getDb(dbPath);

    const journalMode = db
      .query<{ journal_mode: string }, []>("PRAGMA journal_mode")
      .get();
    expect(journalMode?.journal_mode.toLowerCase()).toBe("wal");

    const synchronous = db
      .query<{ synchronous: number }, []>("PRAGMA synchronous")
      .get();
    expect(synchronous?.synchronous).toBe(1);

    const tables = db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
      )
      .all()
      .map((r) => r.name);

    expect(tables).toEqual(
      expect.arrayContaining([
        "runs",
        "query_results",
        "citations",
        "run_metadata",
        "_schema_migrations",
      ]),
    );

    const indexes = db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all()
      .map((r) => r.name);

    expect(indexes).toEqual(
      expect.arrayContaining([
        "idx_runs_started_at",
        "idx_query_results_run_id",
        "idx_citations_domain",
      ]),
    );

    const migrations = db
      .query<{ version: string }, []>(
        "SELECT version FROM _schema_migrations ORDER BY version",
      )
      .all();
    expect(migrations.map((m) => m.version)).toEqual([
      "0001",
      "0002",
      "0003",
      "0004",
    ]);
  });

  it("is idempotent on re-run", () => {
    const first = migrate({ dbPath, migrationsDir: MIGRATIONS_DIR });
    expect(first.applied).toEqual(["0001", "0002", "0003", "0004"]);

    const second = migrate({ dbPath, migrationsDir: MIGRATIONS_DIR });
    expect(second.applied).toEqual([]);
    expect(second.skipped).toEqual(["0001", "0002", "0003", "0004"]);

    const db = getDb(dbPath);
    const count = db
      .query<{ c: number }, []>("SELECT COUNT(*) AS c FROM _schema_migrations")
      .get();
    expect(count?.c).toBe(4);
  });

  it("dry-run does not modify the database (fresh path)", () => {
    const result = migrate({
      dbPath,
      migrationsDir: MIGRATIONS_DIR,
      dryRun: true,
    });

    expect(result.dryRun).toBe(true);
    expect(result.applied).toEqual([]);
    expect(result.planned).toEqual(["0001", "0002", "0003", "0004"]);
    expect(existsSync(dbPath)).toBe(false);
  });

  it("dry-run on already-migrated DB plans nothing", () => {
    migrate({ dbPath, migrationsDir: MIGRATIONS_DIR });

    const result = migrate({
      dbPath,
      migrationsDir: MIGRATIONS_DIR,
      dryRun: true,
    });
    expect(result.planned).toEqual([]);
    expect(result.skipped).toEqual(["0001", "0002", "0003", "0004"]);
  });

  it("creates the runs/ directory if missing", () => {
    expect(existsSync(join(workDir, "runs"))).toBe(false);
    migrate({ dbPath, migrationsDir: MIGRATIONS_DIR });
    expect(statSync(join(workDir, "runs")).isDirectory()).toBe(true);
  });

  it("respects --to flag (toVersion option)", () => {
    const result = migrate({
      dbPath,
      migrationsDir: MIGRATIONS_DIR,
      toVersion: "v0001",
    });
    expect(result.applied).toEqual(["0001"]);
    const finish = migrate({ dbPath, migrationsDir: MIGRATIONS_DIR });
    expect(finish.applied).toEqual(["0002", "0003", "0004"]);

    const stopShort = migrate({
      dbPath: join(workDir, "stop.db"),
      migrationsDir: MIGRATIONS_DIR,
      toVersion: "v0000",
      dryRun: true,
    });
    expect(stopShort.planned).toEqual([]);
  });

  it("schema_version on runs table defaults to 1", () => {
    migrate({ dbPath, migrationsDir: MIGRATIONS_DIR });
    const db = getDb(dbPath);
    db.run(
      `INSERT INTO runs (run_id, started_at, mode, status)
       VALUES ('r1', '2026-01-01T00:00:00Z', 'benchmark', 'success')`,
    );
    const row = db
      .query<{ schema_version: number }, []>(
        "SELECT schema_version FROM runs WHERE run_id='r1'",
      )
      .get();
    expect(row?.schema_version).toBe(1);
  });
});

describe("connection.getDb", () => {
  it("returns a singleton per dbPath", () => {
    const db1 = getDb(dbPath);
    const db2 = getDb(dbPath);
    expect(db1).toBe(db2);
    expect(db1).toBeInstanceOf(Database);
  });
});
