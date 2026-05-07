import { defineCommand } from "citty";

import { migrate } from "../db/migrate";
import { createLogger } from "../utils/logger";

const log = createLogger("cli/db");

const migrateSubcommand = defineCommand({
  meta: {
    name: "migrate",
    description:
      "Apply pending SQLite migrations (or preview them with --dry-run)",
  },
  args: {
    "dry-run": {
      type: "boolean",
      required: false,
      description: "Print the migration plan without modifying the database",
    },
    to: {
      type: "string",
      required: false,
      description: "Stop at this migration version (e.g. v3 or 3)",
    },
    db: {
      type: "string",
      required: false,
      description: "Path to the SQLite database (default: ./runs/index.db)",
    },
    migrations: {
      type: "string",
      required: false,
      description: "Path to the migrations directory (default: ./migrations)",
    },
  },
  async run({ args }) {
    try {
      const result = migrate({
        dryRun: args["dry-run"] === true,
        toVersion: args.to ?? null,
        dbPath: args.db,
        migrationsDir: args.migrations,
      });

      if (result.dryRun) {
        if (result.planned.length === 0) {
          log.info("dry-run: no migrations to apply (database is up to date)");
        } else {
          log.info({ planned: result.planned }, "dry-run: planned migrations");
        }
        if (result.skipped.length > 0) {
          log.info({ skipped: result.skipped }, "dry-run: already applied");
        }
        process.exit(0);
      }

      if (result.applied.length === 0) {
        log.info("database is up to date");
      } else {
        log.info({ applied: result.applied }, "applied migrations");
      }
      if (result.skipped.length > 0) {
        log.info({ skipped: result.skipped }, "skipped (already applied)");
      }
      process.exit(0);
    } catch (error) {
      if (error instanceof Error) {
        log.error(
          { err: { name: error.name, message: error.message } },
          "migrate failed",
        );
      } else {
        log.error({ err: error }, "migrate failed with unknown error");
      }
      process.exit(1);
    }
  },
});

export const dbCommand = defineCommand({
  meta: {
    name: "db",
    description: "Database utilities (migrate, etc.)",
  },
  subCommands: {
    migrate: migrateSubcommand,
  },
});
