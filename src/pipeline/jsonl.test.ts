import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { JsonlWriter } from "./jsonl";

const tempDirs: string[] = [];

function tempRunDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "jax-jsonl-"));
  tempDirs.push(dir);
  return dir;
}

function readLines(writer: JsonlWriter): string[] {
  return readFileSync(writer.filePath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean);
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("JsonlWriter", () => {
  test("appends records as valid JSON lines", async () => {
    const writer = new JsonlWriter(tempRunDir(), "run-1");
    await writer.append({ id: 1 });
    await writer.append({ id: 2 });
    await writer.append({ id: 3 });
    await writer.flush();

    const lines = readLines(writer);
    expect(lines).toHaveLength(3);
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { id: 1 },
      { id: 2 },
      { id: 3 },
    ]);
  });

  test("deduplicates appendIfNew by idempotency key", async () => {
    const writer = new JsonlWriter(tempRunDir(), "run-1");

    expect(await writer.appendIfNew({ id: 1 }, "same-key")).toBe(true);
    expect(await writer.appendIfNew({ id: 2 }, "same-key")).toBe(false);
    await writer.flush();

    const lines = readLines(writer);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "{}").id).toBe(1);
  });

  test("preserves partial records as valid JSON after early close", async () => {
    const runDir = tempRunDir();
    const writer = new JsonlWriter(runDir, "run-1");
    await writer.append({ id: 1 });
    await writer.append({ id: 2 });
    writer.close();

    const sameRunWriter = new JsonlWriter(runDir, "run-1");
    await sameRunWriter.append({ id: 3 });
    await sameRunWriter.append({ id: 4 });
    await sameRunWriter.append({ id: 5 });
    await sameRunWriter.flush();

    const lines = readLines(sameRunWriter);
    expect(lines).toHaveLength(5);
    expect(lines.map((line) => JSON.parse(line).id)).toEqual([1, 2, 3, 4, 5]);
  });
});
