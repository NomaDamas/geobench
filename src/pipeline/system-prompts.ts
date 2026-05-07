import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const CACHE_DIR = ".cache/system-prompts";

export type SystemPromptEntry = {
  id: string;
  provider: string;
  sourceUrl: string;
  sha256: string;
  fetchedAt: string;
  isOfficial: boolean;
  isLeaked: boolean;
  license: string | null;
};

export type SystemPromptManifest = {
  entries: SystemPromptEntry[];
};

export function loadManifest(): SystemPromptManifest {
  const manifestPath = "system-prompts/manifest.json";
  if (!existsSync(manifestPath)) {
    return { entries: [] };
  }
  const raw = readFileSync(manifestPath, "utf8");
  return JSON.parse(raw) as SystemPromptManifest;
}

export function loadSystemPrompt(id: string): { text: string; hash: string } {
  const cachePath = join(CACHE_DIR, `${id}.txt`);
  if (!existsSync(cachePath)) {
    throw new Error(
      `System prompt "${id}" not found in cache. Run: bun run scripts/refresh-system-prompts.ts --id ${id}`,
    );
  }
  const text = readFileSync(cachePath, "utf8");
  const hash = createHash("sha256").update(text).digest("hex");
  return { text, hash };
}
