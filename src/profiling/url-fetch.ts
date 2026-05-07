import { createHash } from "node:crypto";

import { load as loadHtml } from "cheerio";

export type FetchKind =
  | "github_readme"
  | "html_readability"
  | "html_fallback"
  | "plain_text";

export type FetchResult =
  | {
      ok: true;
      url: string;
      contentHash: string;
      text: string;
      kind: FetchKind;
    }
  | {
      ok: false;
      url: string;
      error: string;
    };

export type FetchOptions = {
  fetcher?: typeof fetch;
  maxBytes?: number;
  timeoutMs?: number;
  userAgent?: string;
};

const DEFAULT_MAX_BYTES = 500_000;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_USER_AGENT = "geobench-profiler/0.1";

const STRIP_SELECTORS = [
  "script",
  "style",
  "nav",
  "footer",
  "header",
  "aside",
  "noscript",
];

// Matches:
//   https://github.com/{owner}/{repo}                                (root)
//   https://github.com/{owner}/{repo}/                               (root, trailing slash)
//   https://github.com/{owner}/{repo}/tree/{branch}                  (tree)
//   https://github.com/{owner}/{repo}/blob/{branch}/{path}           (blob)
const GITHUB_URL_RE =
  /^https:\/\/github\.com\/([^/?#]+)\/([^/?#]+?)(?:\/(tree|blob)\/([^/?#]+)(?:\/(.+?))?)?\/?$/;

interface GithubUrlInfo {
  owner: string;
  repo: string;
  kind: "root" | "tree" | "blob";
  branch?: string;
  path?: string;
}

function parseGithubUrl(url: string): GithubUrlInfo | null {
  const match = GITHUB_URL_RE.exec(url);
  if (!match) return null;
  const owner = match[1];
  const rawRepo = match[2];
  const mode = match[3];
  const branch = match[4];
  const path = match[5];
  if (!owner || !rawRepo) return null;
  const repo = rawRepo.replace(/\.git$/, "");
  if (!mode) {
    return { owner, repo, kind: "root" };
  }
  if (mode === "tree") {
    return { owner, repo, kind: "tree", branch };
  }
  if (mode === "blob") {
    return { owner, repo, kind: "blob", branch, path };
  }
  return null;
}

interface FetchAttempt {
  ok: boolean;
  status: number;
  body: string;
  networkError?: string;
}

interface InternalFetchOpts {
  timeoutMs: number;
  maxBytes: number;
  userAgent: string;
  extraHeaders?: Record<string, string>;
}

async function fetchTextWithLimit(
  url: string,
  fetcher: typeof fetch,
  opts: InternalFetchOpts,
): Promise<FetchAttempt> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, opts.timeoutMs);
  try {
    const headers: Record<string, string> = {
      "user-agent": opts.userAgent,
      ...(opts.extraHeaders ?? {}),
    };
    const response = await fetcher(url, {
      headers,
      signal: controller.signal,
    });
    if (!response.ok) {
      // Drain response body to avoid leaking sockets on real fetch.
      try {
        await response.text();
      } catch {}
      return { ok: false, status: response.status, body: "" };
    }
    const raw = await response.text();
    const body =
      raw.length > opts.maxBytes ? raw.slice(0, opts.maxBytes) : raw;
    return { ok: true, status: response.status, body };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return { ok: false, status: 0, body: "", networkError: message };
  } finally {
    clearTimeout(timer);
  }
}

function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function buildResult(
  url: string,
  text: string,
  kind: FetchKind,
): FetchResult {
  if (text.length === 0) {
    return { ok: false, url, error: "empty content extracted" };
  }
  return {
    ok: true,
    url,
    text,
    contentHash: sha256Hex(text),
    kind,
  };
}

function attemptToError(url: string, attempt: FetchAttempt): FetchResult {
  if (attempt.status === 0 && attempt.networkError !== undefined) {
    return { ok: false, url, error: `fetch failed: ${attempt.networkError}` };
  }
  return { ok: false, url, error: `HTTP ${attempt.status}` };
}

interface ReadabilityParseResult {
  textContent?: string | null;
}

interface ReadabilityCtor {
  new (
    doc: unknown,
    options?: Record<string, unknown>,
  ): { parse(): ReadabilityParseResult | null };
}

interface ReadabilityModule {
  Readability: ReadabilityCtor;
}

interface JSDomCtor {
  new (
    html: string,
    options?: Record<string, unknown>,
  ): { window: { document: unknown } };
}

interface JSDomModule {
  JSDOM: JSDomCtor;
}

async function tryDynamicImport<T>(
  specifier: string,
  guard: (mod: unknown) => mod is T,
): Promise<T | null> {
  try {
    // Variable specifier prevents bundlers from statically resolving the optional dep.
    const moduleName: string = specifier;
    const mod: unknown = await import(moduleName);
    return guard(mod) ? mod : null;
  } catch {
    return null;
  }
}

function isReadabilityModule(mod: unknown): mod is ReadabilityModule {
  if (mod === null || typeof mod !== "object") return false;
  const candidate = (mod as { Readability?: unknown }).Readability;
  return typeof candidate === "function";
}

function isJSDomModule(mod: unknown): mod is JSDomModule {
  if (mod === null || typeof mod !== "object") return false;
  const candidate = (mod as { JSDOM?: unknown }).JSDOM;
  return typeof candidate === "function";
}

async function tryReadabilityExtract(html: string): Promise<string | null> {
  // Readability requires a DOM document. Without jsdom (or another DOM impl)
  // we cannot run it, so this path is best-effort and returns null on any
  // missing dependency or failure — callers fall back to cheerio extraction.
  const readabilityMod = await tryDynamicImport(
    "@mozilla/readability",
    isReadabilityModule,
  );
  if (!readabilityMod) return null;
  const domMod = await tryDynamicImport("jsdom", isJSDomModule);
  if (!domMod) return null;
  try {
    const dom = new domMod.JSDOM(html);
    const reader = new readabilityMod.Readability(dom.window.document);
    const parsed = reader.parse();
    if (!parsed || !parsed.textContent) return null;
    const collapsed = collapseWhitespace(parsed.textContent);
    return collapsed.length > 0 ? collapsed : null;
  } catch {
    return null;
  }
}

async function extractTextFromHtml(
  html: string,
): Promise<{ text: string; kind: "html_readability" | "html_fallback" }> {
  const readabilityText = await tryReadabilityExtract(html);
  if (readabilityText !== null) {
    return { text: readabilityText, kind: "html_readability" };
  }

  const $ = loadHtml(html);
  for (const selector of STRIP_SELECTORS) {
    $(selector).remove();
  }
  const mainText = collapseWhitespace($("main").text());
  if (mainText.length > 0) {
    return { text: mainText, kind: "html_fallback" };
  }
  const bodyText = collapseWhitespace($("body").text());
  return { text: bodyText, kind: "html_fallback" };
}

function rawGithubUrl(
  owner: string,
  repo: string,
  branch: string,
  path: string,
): string {
  return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`;
}

async function fetchGithubReadme(
  info: GithubUrlInfo,
  url: string,
  fetcher: typeof fetch,
  opts: InternalFetchOpts,
): Promise<FetchResult> {
  // For root URLs the spec defaults to `main` then falls back to `master`.
  // For /tree/{branch} URLs we honour the explicit branch and skip `master`,
  // since fetching another branch's README would silently mislead callers.
  const branches: string[] =
    info.kind === "tree" && info.branch ? [info.branch] : ["main", "master"];

  for (const branch of branches) {
    const attempt = await fetchTextWithLimit(
      rawGithubUrl(info.owner, info.repo, branch, "README.md"),
      fetcher,
      opts,
    );
    if (attempt.ok) {
      return buildResult(url, attempt.body.trim(), "github_readme");
    }
    if (attempt.status !== 404) {
      return attemptToError(url, attempt);
    }
  }

  const apiHeaders: Record<string, string> = {
    accept: "application/vnd.github.raw",
  };
  const token = process.env.GITHUB_TOKEN;
  if (token !== undefined && token.length > 0) {
    apiHeaders.authorization = `Bearer ${token}`;
  }
  const apiAttempt = await fetchTextWithLimit(
    `https://api.github.com/repos/${info.owner}/${info.repo}/readme`,
    fetcher,
    { ...opts, extraHeaders: apiHeaders },
  );
  if (apiAttempt.ok) {
    return buildResult(url, apiAttempt.body.trim(), "github_readme");
  }
  return attemptToError(url, apiAttempt);
}

const MARKDOWN_EXTS = [".md", ".markdown", ".txt"];

function isPlainTextPath(path: string): boolean {
  const lower = path.toLowerCase();
  return MARKDOWN_EXTS.some((ext) => lower.endsWith(ext));
}

async function fetchGithubBlob(
  info: GithubUrlInfo,
  url: string,
  fetcher: typeof fetch,
  opts: InternalFetchOpts,
): Promise<FetchResult> {
  if (
    info.branch === undefined ||
    info.branch.length === 0 ||
    info.path === undefined ||
    info.path.length === 0
  ) {
    return { ok: false, url, error: "invalid GitHub blob URL" };
  }
  const attempt = await fetchTextWithLimit(
    rawGithubUrl(info.owner, info.repo, info.branch, info.path),
    fetcher,
    opts,
  );
  if (!attempt.ok) {
    return attemptToError(url, attempt);
  }
  if (isPlainTextPath(info.path)) {
    return buildResult(url, attempt.body.trim(), "plain_text");
  }
  const { text, kind } = await extractTextFromHtml(attempt.body);
  return buildResult(url, text, kind);
}

async function fetchGenericHtml(
  url: string,
  fetcher: typeof fetch,
  opts: InternalFetchOpts,
): Promise<FetchResult> {
  const attempt = await fetchTextWithLimit(url, fetcher, opts);
  if (!attempt.ok) {
    return attemptToError(url, attempt);
  }
  const { text, kind } = await extractTextFromHtml(attempt.body);
  return buildResult(url, text, kind);
}

export async function fetchSourceContent(
  url: string,
  options: FetchOptions = {},
): Promise<FetchResult> {
  const fetcher = options.fetcher ?? fetch;
  const opts: InternalFetchOpts = {
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxBytes: options.maxBytes ?? DEFAULT_MAX_BYTES,
    userAgent: options.userAgent ?? DEFAULT_USER_AGENT,
  };

  const githubInfo = parseGithubUrl(url);
  if (githubInfo) {
    if (githubInfo.kind === "blob") {
      return fetchGithubBlob(githubInfo, url, fetcher, opts);
    }
    return fetchGithubReadme(githubInfo, url, fetcher, opts);
  }

  return fetchGenericHtml(url, fetcher, opts);
}
