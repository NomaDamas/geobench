import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";

import { fetchSourceContent } from "./url-fetch";

function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

type MockResponse = {
  ok: boolean;
  status: number;
  body: string;
};

function makeFetcher(
  routes: Record<string, MockResponse>,
): typeof fetch {
  const fn = async (input: Request | URL | string) => {
    const url = typeof input === "string" ? input : input.toString();
    const r = routes[url];
    if (!r) {
      return {
        ok: false,
        status: 404,
        text: async () => "",
      } as unknown as Response;
    }
    return {
      ok: r.ok,
      status: r.status,
      text: async () => r.body,
    } as unknown as Response;
  };
  return fn as unknown as typeof fetch;
}

describe("fetchSourceContent", () => {
  test("github root URL fetches README from main branch", async () => {
    const url = "https://github.com/owner/repo";
    const readme = "# Owner Repo\n\nThis is the readme content.";
    const fetcher = makeFetcher({
      "https://raw.githubusercontent.com/owner/repo/main/README.md": {
        ok: true,
        status: 200,
        body: readme,
      },
    });
    const result = await fetchSourceContent(url, { fetcher });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.kind).toBe("github_readme");
      expect(result.text).toContain("Owner Repo");
      expect(result.contentHash).toBe(sha256Hex(result.text));
    }
  });

  test("github root URL falls back to master when main 404s", async () => {
    const url = "https://github.com/owner/repo";
    const readme = "# Master Branch Readme";
    const fetcher = makeFetcher({
      "https://raw.githubusercontent.com/owner/repo/main/README.md": {
        ok: false,
        status: 404,
        body: "",
      },
      "https://raw.githubusercontent.com/owner/repo/master/README.md": {
        ok: true,
        status: 200,
        body: readme,
      },
    });
    const result = await fetchSourceContent(url, { fetcher });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.kind).toBe("github_readme");
      expect(result.text).toContain("Master Branch Readme");
    }
  });

  test("github tree URL honors specific branch", async () => {
    const url = "https://github.com/owner/repo/tree/develop";
    const readme = "# Develop branch readme";
    const fetcher = makeFetcher({
      "https://raw.githubusercontent.com/owner/repo/develop/README.md": {
        ok: true,
        status: 200,
        body: readme,
      },
    });
    const result = await fetchSourceContent(url, { fetcher });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.text).toContain("Develop");
  });

  test("github blob URL with markdown path returns plain_text", async () => {
    const url = "https://github.com/owner/repo/blob/main/docs/intro.md";
    const md = "## Intro\n\nSome markdown body.";
    const fetcher = makeFetcher({
      "https://raw.githubusercontent.com/owner/repo/main/docs/intro.md": {
        ok: true,
        status: 200,
        body: md,
      },
    });
    const result = await fetchSourceContent(url, { fetcher });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.kind).toBe("plain_text");
      expect(result.text).toContain("Intro");
    }
  });

  test("html page with <main> falls back when readability unavailable", async () => {
    const url = "https://example.com/landing";
    const html = `<html><body><main>Real content here</main></body></html>`;
    const fetcher = makeFetcher({
      [url]: { ok: true, status: 200, body: html },
    });
    const result = await fetchSourceContent(url, { fetcher });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.text).toBe("Real content here");
      expect(["html_fallback", "html_readability"]).toContain(result.kind);
    }
  });

  test("html page without main element falls back to body", async () => {
    const url = "https://example.com/no-main";
    const html = `<html><body><div>Body content only</div></body></html>`;
    const fetcher = makeFetcher({
      [url]: { ok: true, status: 200, body: html },
    });
    const result = await fetchSourceContent(url, { fetcher });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.text).toContain("Body content only");
    }
  });

  test("strips script, style, nav, footer, header, aside, noscript", async () => {
    const url = "https://example.com/strip";
    const html = `
      <html><body>
        <script>alert(1)</script>
        <style>body{display:none}</style>
        <nav>menu link</nav>
        <header>top header</header>
        <aside>side rail</aside>
        <noscript>no js</noscript>
        <main>real content</main>
        <footer>footer fluff</footer>
      </body></html>
    `;
    const fetcher = makeFetcher({
      [url]: { ok: true, status: 200, body: html },
    });
    const result = await fetchSourceContent(url, { fetcher });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.text).toBe("real content");
      expect(result.text).not.toContain("alert");
      expect(result.text).not.toContain("menu");
      expect(result.text).not.toContain("footer");
      expect(result.text).not.toContain("aside");
    }
  });

  test("network error returns ok=false with fetch failed message", async () => {
    const url = "https://example.com/network-fail";
    const fetcher = (async () => {
      throw new Error("connection reset");
    }) as unknown as typeof fetch;
    const result = await fetchSourceContent(url, { fetcher });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/fetch failed/);
      expect(result.error).toContain("connection reset");
    }
  });

  test("HTTP 404 returns ok=false with HTTP status", async () => {
    const url = "https://example.com/missing";
    const fetcher = makeFetcher({
      [url]: { ok: false, status: 404, body: "" },
    });
    const result = await fetchSourceContent(url, { fetcher });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/HTTP 404/);
    }
  });

  test("empty extracted content returns ok=false", async () => {
    const url = "https://example.com/empty";
    const html = `<html><body></body></html>`;
    const fetcher = makeFetcher({
      [url]: { ok: true, status: 200, body: html },
    });
    const result = await fetchSourceContent(url, { fetcher });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/empty/);
    }
  });

  test("contentHash is deterministic for identical input", async () => {
    const url = "https://example.com/det";
    const html = `<html><body><main>Same content</main></body></html>`;
    const fetcher = makeFetcher({
      [url]: { ok: true, status: 200, body: html },
    });
    const a = await fetchSourceContent(url, { fetcher });
    const b = await fetchSourceContent(url, { fetcher });
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(a.contentHash).toBe(b.contentHash);
    }
  });

  test("maxBytes truncates oversized body but still succeeds", async () => {
    const url = "https://example.com/big";
    const big = "x".repeat(200_000);
    const html = `<html><body><main>${big}</main></body></html>`;
    const fetcher = makeFetcher({
      [url]: { ok: true, status: 200, body: html },
    });
    const result = await fetchSourceContent(url, { fetcher, maxBytes: 1000 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.text.length).toBeLessThanOrEqual(1000);
    }
  });
});
