import type { ProductSpec, ProviderResponse } from "../types";

/**
 * Source of a deterministic rank match.
 *
 * - `"list"`: explicit list marker (numbered, bullet, circled, Korean
 *   ordinals/numeric ordinals, Japanese ordinals).
 * - `"prose"`: prose-style ordinal markers (Korean prose markers,
 *   English `First,/Second,/...`, Japanese `第N` / `N番目`).
 * - `null`: no deterministic rank could be assigned.
 */
export type DeterministicRankSource = "list" | "prose" | null;

/**
 * Result of {@link computeDeterministicRank}. Mirrors the original
 * Pass-1 parser output of `src/scoring/rank.ts` (`parseListPass1`),
 * minus the internal `terminal` flag which was a control-flow signal
 * for the judge fallback in the legacy two-pass design.
 */
export type DeterministicRankResult = {
  rank: number | null;
  source: DeterministicRankSource;
  evidence: string | null;
};

type MarkerFamily = "list" | "prose";

type ParsedItem = {
  rank: number;
  source: MarkerFamily;
  start: number;
  end: number;
  text: string;
  evidence: string;
};

type LineItem = {
  rank: number;
  source: MarkerFamily;
  markerKind: "bullet" | "ko-prose" | "other";
};

const CIRCLED_ONE = "①".codePointAt(0) ?? 0x2460;
const CIRCLED_TWENTY = "⑳".codePointAt(0) ?? 0x2473;

const KOREAN_ORDINALS = new Map<string, number>([
  ["첫째", 1],
  ["둘째", 2],
  ["셋째", 3],
  ["넷째", 4],
  ["다섯째", 5],
  ["여섯째", 6],
  ["일곱째", 7],
  ["여덟째", 8],
  ["아홉째", 9],
  ["열째", 10],
]);

const KOREAN_NUMERIC_ORDINALS = new Map<string, number>([
  ["첫 번째", 1],
  ["두 번째", 2],
  ["세 번째", 3],
  ["네 번째", 4],
  ["다섯 번째", 5],
  ["여섯 번째", 6],
  ["일곱 번째", 7],
  ["여덟 번째", 8],
  ["아홉 번째", 9],
  ["열 번째", 10],
]);

const JAPANESE_ORDINALS = new Map<string, number>([
  ["第一", 1],
  ["第二", 2],
  ["第三", 3],
  ["第四", 4],
  ["第五", 5],
  ["第六", 6],
  ["第七", 7],
  ["第八", 8],
  ["第九", 9],
  ["第十", 10],
]);

const ENGLISH_ORDINALS = new Map<string, number>([
  ["First", 1],
  ["Second", 2],
  ["Third", 3],
  ["Fourth", 4],
  ["Fifth", 5],
]);

const KOREAN_PROSE_MARKERS = new Set<string>([
  "먼저",
  "다음으로",
  "그다음에",
  "마지막으로",
]);

/**
 * Audit-only deterministic rank parser.
 *
 * Replicates the behavior of the original two-pass Pass-1 parser
 * (`parseListPass1` in `src/scoring/rank.ts`):
 *   - markdown numbered lists (`1./2./① ② ③` etc.)
 *   - Korean ordinal markers (첫째, 둘째, 1순위, 1위, 첫 번째)
 *   - bullet lists with implicit order (`-`, `*`, `•`)
 *   - Korean prose markers (먼저, 다음으로, 그다음에, 마지막으로)
 *   - English prose markers (First, Second, Third, Fourth, Fifth)
 *   - Japanese ordinals (第一, 第二, 1番目)
 *   - negative-list heading suppression (비추천, Avoid, おすすめしない, ...)
 *   - contrast-term deferral (보다, 대신, better than, instead of, より, ...)
 *   - alias matching with word-boundary check for short aliases (<3 chars)
 *
 * IMPORTANT: This module is **never** used as the primary rank decision
 * in the judge-first redesign. It is consumed by `rank.ts` only to
 * compute the audit fields `deterministic_rank` and
 * `deterministic_agrees_with_judge` for calibration telemetry.
 *
 * Pure function: no LLM calls, no I/O, no side effects.
 *
 * @param response Provider response. Non-success responses always yield a null result.
 * @param spec Product spec providing target name, aliases, and romanizations to match against.
 * @returns The deterministic rank, its marker family, and the matched line evidence (or all-null if unranked).
 */
export function computeDeterministicRank(
  response: ProviderResponse,
  spec: ProductSpec,
): DeterministicRankResult {
  if (response.status !== "success") {
    return { rank: null, source: null, evidence: null };
  }

  const text = response.extracted_text.normalize("NFC");
  return parseListPass1(text, spec);
}

function parseListPass1(text: string, spec: ProductSpec): DeterministicRankResult {
  const items = parseRankedItems(text);
  let best: DeterministicRankResult = { rank: null, source: null, evidence: null };

  for (const item of items) {
    if (!matchesSpec(item.text, spec)) {
      continue;
    }

    if (hasNegativeHeading(text, item.start)) {
      continue;
    }

    if (hasContrastTerm(item.text)) {
      return { rank: null, source: null, evidence: null };
    }

    if (best.rank === null || item.rank < best.rank) {
      best = { rank: item.rank, source: item.source, evidence: item.evidence };
    }
  }

  return best;
}

function parseRankedItems(text: string): ParsedItem[] {
  const items: ParsedItem[] = [];
  const lines = text.split(/(?<=\n)/u);
  let offset = 0;
  let bulletRank = 0;
  let koreanProseRank = 0;

  for (const rawLine of lines) {
    const line = rawLine.replace(/[\r\n]+$/u, "");
    const leadingWhitespace = line.match(/^\s*/u)?.[0].length ?? 0;
    const trimmed = line.trimStart();
    const item = parseLineItem(trimmed, bulletRank, koreanProseRank);

    if (item !== null) {
      if (item.markerKind === "bullet") {
        bulletRank += 1;
      }
      if (item.markerKind === "ko-prose") {
        koreanProseRank += 1;
      }

      const start = offset + leadingWhitespace;
      items.push({
        rank: item.rank,
        source: item.source,
        start,
        end: offset + line.length,
        text: trimmed,
        evidence: line.slice(leadingWhitespace).trimEnd(),
      });
    } else if (trimmed.length > 0 && !isContinuationLine(trimmed)) {
      bulletRank = 0;
      koreanProseRank = 0;
    }

    offset += rawLine.length;
  }

  return items;
}

function parseLineItem(
  line: string,
  bulletRank: number,
  koreanProseRank: number,
): LineItem | null {
  const numbered = line.match(/^(\d{1,2})[.)]\s+/u);
  if (numbered !== null) {
    return { rank: Number(numbered[1]), source: "list", markerKind: "other" };
  }

  const bullet = line.match(/^[-*•]\s+/u);
  if (bullet !== null) {
    return { rank: bulletRank + 1, source: "list", markerKind: "bullet" };
  }

  const circled = line.codePointAt(0);
  if (circled !== undefined && circled >= CIRCLED_ONE && circled <= CIRCLED_TWENTY) {
    return { rank: circled - CIRCLED_ONE + 1, source: "list", markerKind: "other" };
  }

  const koreanRank = line.match(/^(\d{1,2})(순위|위)(?=\s|[:：.)-]|$)/u);
  if (koreanRank !== null) {
    return { rank: Number(koreanRank[1]), source: "list", markerKind: "other" };
  }

  for (const [marker, rank] of KOREAN_ORDINALS) {
    if (line.startsWith(marker)) {
      return { rank, source: "list", markerKind: "other" };
    }
  }

  for (const [marker, rank] of KOREAN_NUMERIC_ORDINALS) {
    if (line.startsWith(marker)) {
      return { rank, source: "list", markerKind: "other" };
    }
  }

  for (const marker of KOREAN_PROSE_MARKERS) {
    if (line.startsWith(marker)) {
      const rank = marker === "마지막으로" ? koreanProseRank + 1 : koreanProseRank + 1;
      return { rank, source: "prose", markerKind: "ko-prose" };
    }
  }

  for (const [marker, rank] of JAPANESE_ORDINALS) {
    if (line.startsWith(marker)) {
      return { rank, source: "prose", markerKind: "other" };
    }
  }

  const japaneseNumeric = line.match(/^(\d{1,2})番目/u);
  if (japaneseNumeric !== null) {
    return { rank: Number(japaneseNumeric[1]), source: "prose", markerKind: "other" };
  }

  for (const [marker, rank] of ENGLISH_ORDINALS) {
    if (line.startsWith(`${marker},`)) {
      return { rank, source: "prose", markerKind: "other" };
    }
  }

  return null;
}

function isContinuationLine(line: string): boolean {
  return /^[,:;\-–—)]/u.test(line);
}

function hasNegativeHeading(text: string, itemStart: number): boolean {
  const window = text.slice(Math.max(0, itemStart - 200), itemStart);
  return /(?:^|\n)\s*(?:Avoid|Not recommended|Don't pick|Bad choices|비추천|피해야 할|추천하지 않|피하세요|避ける|おすすめしない)(?:\s*[:：]|[^\n]{0,80})/iu.test(
    window,
  );
}

function hasContrastTerm(text: string): boolean {
  return /\s(?:better than|instead of|rather than|worse than)\s/iu.test(text)
    || /(?:보다\s|\s대신\s|\s비해)/u.test(text)
    || /(?:\sより\s|\sの代わりに\s)/u.test(text);
}

function matchesSpec(text: string, spec: ProductSpec): boolean {
  const normalizedText = text.normalize("NFC");
  const lowerText = normalizedText.toLocaleLowerCase("en-US");

  for (const term of getTerms(spec)) {
    const normalizedTerm = term.normalize("NFC");
    if (normalizedTerm.length === 0) {
      continue;
    }

    const lowerTerm = normalizedTerm.toLocaleLowerCase("en-US");
    if (normalizedTerm.length < 3) {
      if (containsShortTerm(lowerText, lowerTerm)) {
        return true;
      }
      continue;
    }

    if (lowerText.includes(lowerTerm)) {
      return true;
    }
  }

  return false;
}

function containsShortTerm(text: string, term: string): boolean {
  const escaped = escapeRegExp(term);
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, "u").test(
    text,
  );
}

function getTerms(spec: ProductSpec): string[] {
  return [spec.name, ...spec.aliases, ...spec.romanizations].filter(
    (term) => term.length > 0,
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
