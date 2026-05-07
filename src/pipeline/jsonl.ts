import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { appendFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

type JsonRecord = Record<string, unknown>;

function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export class JsonlWriter {
  readonly filePath: string;
  #keys = new Set<string>();
  #chain: Promise<void> = Promise.resolve();

  constructor(runDir: string, runId: string) {
    const dir = join(runDir, runId);
    mkdirSync(dir, { recursive: true });
    this.filePath = join(dir, "raw.jsonl");
    this.#rebuildKeys();
  }

  #rebuildKeys(): void {
    if (!existsSync(this.filePath)) {
      return;
    }

    const content = readFileSync(this.filePath, "utf8");
    for (const line of content.split("\n")) {
      if (line.trim().length === 0) continue;
      try {
        const record = JSON.parse(line) as {
          idempotency_key_hash?: unknown;
          idempotencyKey?: unknown;
        };
        if (typeof record.idempotency_key_hash === "string") {
          this.#keys.add(record.idempotency_key_hash);
        } else if (typeof record.idempotencyKey === "string") {
          this.#keys.add(hashKey(record.idempotencyKey));
        }
      } catch {}
    }
  }

  append(record: object): Promise<void> {
    const line = `${JSON.stringify(record)}\n`;
    this.#chain = this.#chain.then(async () => {
      await mkdir(dirname(this.filePath), { recursive: true });
      await appendFile(this.filePath, line, "utf8");
    });
    return this.#chain;
  }

  async appendIfNew(record: object, idempotencyKey: string): Promise<boolean> {
    const key = hashKey(idempotencyKey);
    if (this.#keys.has(key)) {
      return false;
    }
    this.#keys.add(key);
    await this.append({ ...(record as JsonRecord), idempotency_key_hash: key });
    return true;
  }

  async flush(): Promise<void> {
    await this.#chain;
  }

  close(): void {
    void this.flush();
  }
}
