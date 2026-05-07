import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CACHE_DIR = ".cache/system-prompts";
const MANIFEST_PATH = "system-prompts/manifest.json";

type ManifestEntry = {
  id: string;
  provider: string;
  sourceUrl: string;
  sha256: string;
  fetchedAt: string;
  isOfficial: boolean;
  isLeaked: boolean;
  license: string | null;
};

type Manifest = { entries: ManifestEntry[] };

const KNOWN_PROMPTS: Omit<ManifestEntry, "sha256" | "fetchedAt">[] = [
  {
    id: "anthropic-published-claude-2025-Q1",
    provider: "anthropic",
    sourceUrl: "https://docs.anthropic.com/en/release-notes/system-prompts",
    isOfficial: true,
    isLeaked: false,
    license: "anthropic-docs-fair-use",
  },
  {
    id: "openai-leaked-chatgpt-2025-Q1",
    provider: "openai",
    sourceUrl:
      "https://raw.githubusercontent.com/jujumilk3/leaked-system-prompts/main/chatgpt_20250101.md",
    isOfficial: false,
    isLeaked: true,
    license: null,
  },
  {
    id: "google-leaked-gemini-2025-Q1",
    provider: "google",
    sourceUrl:
      "https://raw.githubusercontent.com/asgeirtj/system_prompts_leaks/main/gemini.md",
    isOfficial: false,
    isLeaked: true,
    license: null,
  },
  {
    id: "xai-leaked-grok-2025-Q1",
    provider: "xai",
    sourceUrl:
      "https://raw.githubusercontent.com/asgeirtj/system_prompts_leaks/main/grok.md",
    isOfficial: false,
    isLeaked: true,
    license: null,
  },
];

async function fetchText(url: string): Promise<string> {
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} fetching ${url}`);
  }
  return resp.text();
}

async function refreshOne(id: string): Promise<void> {
  const meta = KNOWN_PROMPTS.find((p) => p.id === id);
  if (!meta) {
    throw new Error(
      `Unknown prompt id: ${id}. Known: ${KNOWN_PROMPTS.map((p) => p.id).join(", ")}`,
    );
  }

  if (meta.isLeaked) {
    process.stderr.write(
      `WARNING: "${id}" is an unofficial/leaked system prompt. Use at your own risk. Provider may detect and rotate.\n`,
    );
  }

  process.stdout.write(`Fetching ${id} from ${meta.sourceUrl}...\n`);
  const text = await fetchText(meta.sourceUrl);
  const sha256 = createHash("sha256").update(text).digest("hex");
  const fetchedAt = new Date().toISOString();

  mkdirSync(CACHE_DIR, { recursive: true });
  const cachePath = join(CACHE_DIR, `${id}.txt`);
  writeFileSync(cachePath, text);

  const manifest: Manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
  const existing = manifest.entries.findIndex((e) => e.id === id);
  const entry: ManifestEntry = { ...meta, sha256, fetchedAt };
  if (existing >= 0) {
    manifest.entries[existing] = entry;
  } else {
    manifest.entries.push(entry);
  }
  writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  process.stdout.write(
    `Saved to ${cachePath} (sha256: ${sha256.slice(0, 16)}...)\n`,
  );
}

const args = process.argv.slice(2);
const idIdx = args.indexOf("--id");
if (idIdx === -1 || !args[idIdx + 1]) {
  process.stderr.write(
    `Usage: bun run scripts/refresh-system-prompts.ts --id <prompt-id>\n`,
  );
  process.stderr.write(
    `Known IDs: ${KNOWN_PROMPTS.map((p) => p.id).join(", ")}\n`,
  );
  process.exit(1);
}

const targetId = args[idIdx + 1];
await refreshOne(targetId);
