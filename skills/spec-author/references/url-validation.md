# URL Validation

Before adding a URL to `discovery_sources`, verify it's reachable and will produce useful content for the profiler.

---

## Quick HEAD probe

The fastest check: does the URL respond at all?

```bash
# HEAD probe — verify URL responds 2xx or 3xx
curl -sIL --max-time 10 "<url>" | head -1
```

Expected output for a good URL:
```
HTTP/2 200
```

Or a redirect that resolves to 200:
```
HTTP/1.1 301 Moved Permanently
...
HTTP/2 200
```

---

## GitHub-specific check

For GitHub URLs, verify the repo exists and is public:

```bash
# If gh CLI is installed
gh api repos/<owner>/<repo> --jq '.default_branch'

# Without gh CLI — just HEAD probe the README directly
curl -sIL --max-time 10 "https://github.com/<owner>/<repo>" | head -1
```

The profiler fetches `https://github.com/owner/repo` and resolves the default branch automatically. You don't need to specify the branch.

If the repo is private, the profiler will get a 404 or 302 to a login page. Use the public README URL if one exists, or find a different source.

---

## Failure modes and what to do

### 404 Not Found

```
HTTP/2 404
```

The URL doesn't exist. Ask the user to check the URL or supply an alternative. Common causes:
- Typo in the URL
- Page was moved or deleted
- GitHub repo was renamed

**Action:** Re-ask for the correct URL.

---

### 403 Forbidden / Cloudflare / Paywall

```
HTTP/2 403
```

or

```
HTTP/2 200
```
(but the page is a login wall or CAPTCHA challenge)

The server is blocking automated requests. The profiler fetches raw HTML; if the page requires a browser session, JavaScript execution, or login, it will get little or no useful content.

**Action:** Warn the user: "This URL may not parse correctly during profiling. The profiler fetches raw HTML without executing JavaScript. If the page requires login or shows a CAPTCHA, the profiler will get little content. Consider using a different source — a GitHub README or a docs page that doesn't require login."

Mark the source as "may fail" but don't block the user from including it. The profiler will report a fetch failure and continue with other sources.

---

### 301/302 redirect chain

```
HTTP/1.1 301 Moved Permanently
Location: https://new-url.com/...
...
HTTP/2 200
```

A redirect is fine — `curl -L` follows it. Use the **final URL** (after all redirects) in the spec, not the original. This avoids unnecessary redirect hops during profiling.

**Action:** Extract the final URL from the redirect chain and suggest it to the user.

```bash
# Get the final URL after all redirects
curl -sIL --max-time 10 "<url>" | grep -i "^location:" | tail -1
```

---

### HTTP (not HTTPS)

```
HTTP/1.1 200 OK
```

The URL uses plain HTTP. The Zod schema validates `discovery_sources` entries as URLs, and while it doesn't enforce HTTPS, the profiler may encounter issues with HTTP-only sites (mixed content, redirects to HTTPS).

**Action:** Reject HTTP URLs. Ask: "Does `https://[domain]` work? The profiler works best with HTTPS URLs."

---

### Timeout / no response

```
curl: (28) Operation timed out after 10000 milliseconds
```

The server isn't responding. Could be:
- Server is down
- URL is wrong
- Network issue

**Action:** Ask the user to verify the URL in a browser. If it works in a browser but not via curl, it may be blocking automated requests (see 403 above).

---

### Redirect loop

```
HTTP/1.1 301 Moved Permanently
Location: https://same-url.com/...
...
curl: (47) Maximum (50) redirects followed
```

**Action:** Don't use this URL. Ask for an alternative.

---

## Content quality check (optional but useful)

After confirming the URL responds, do a quick content check to see if it has useful text:

```bash
# Fetch the first 2000 chars of the page body
curl -sL --max-time 15 "<url>" | head -c 2000
```

Look for:
- Actual prose text describing the product
- Feature descriptions, use cases, or user workflows
- Not just navigation menus, JavaScript bundles, or image tags

If the output is mostly `<script>`, `<style>`, or empty `<div>` tags, the page is JavaScript-rendered and the profiler will get little useful content.

---

## Summary table

| HTTP status | Meaning | Action |
|---|---|---|
| 200 | OK | Use the URL |
| 301/302 | Redirect | Follow to final URL; use final URL in spec |
| 403 | Blocked / paywall | Warn user; mark as "may fail" |
| 404 | Not found | Re-ask for correct URL |
| 429 | Rate limited | Try again later; for GitHub, set `GITHUB_TOKEN` |
| 5xx | Server error | Try again; if persistent, use alternative |
| Timeout | No response | Verify in browser; may be blocking automated requests |
| HTTP (not HTTPS) | Insecure | Ask for HTTPS version |

---

## GitHub rate limits

Unauthenticated GitHub requests are rate-limited to 60/hour. If the profiler hits rate limits on GitHub sources:

```bash
# Set GITHUB_TOKEN before running the profiler
export GITHUB_TOKEN=your_personal_access_token
bun run src/cli/index.ts profile fixtures/your-spec.yaml
```

A personal access token with no special scopes is sufficient for reading public repos.
