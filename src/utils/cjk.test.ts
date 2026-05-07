import { describe, expect, test } from "bun:test";

import {
  containsCharLevel,
  decomposeHangul,
  detectScript,
  extractKoreanMorphemes,
  normalizeForMatch,
} from "./cjk";

describe("containsCharLevel", () => {
  const koreanFixture = "삼성전자가 갤럭시폰을 발표했다";

  test("matches Korean substrings at character level", () => {
    expect(containsCharLevel(koreanFixture, "삼성전자")).toBe(true);
    expect(containsCharLevel(koreanFixture, "삼성")).toBe(true);
    expect(containsCharLevel(koreanFixture, "전자")).toBe(true);
    expect(containsCharLevel(koreanFixture, "Samsung")).toBe(false);
    expect(containsCharLevel(koreanFixture, "Apple")).toBe(false);
  });

  test("matches Japanese, Chinese, Latin, and mixed text without word tokenization", () => {
    expect(containsCharLevel("東京都でこんにちは", "こんにちは")).toBe(true);
    expect(containsCharLevel("北京大学", "大学")).toBe(true);
    expect(containsCharLevel("Galaxy phone", "phone")).toBe(true);
    expect(containsCharLevel("Samsung 삼성", "ng 삼")).toBe(true);
  });

  test("normalizes NFC before matching", () => {
    expect(containsCharLevel("cafe\u0301", "café")).toBe(true);
  });
});

describe("decomposeHangul", () => {
  test("decomposes Hangul syllables to jamo", () => {
    const decomposed = decomposeHangul("가");

    expect(decomposed).toContain("ㄱ");
    expect(decomposed).toContain("ㅏ");
    expect(decomposed).toBe("ㄱㅏ");
  });

  test("decomposes Korean words while preserving non-Hangul characters", () => {
    expect(decomposeHangul("갤럭시")).toBe("ㄱㅐㄹㄹㅓㄱㅅㅣ");
    expect(decomposeHangul("A갤1")).toContain("Aㄱㅐㄹ1");
  });
});

describe("extractKoreanMorphemes", () => {
  test("strips common particles and returns stem candidates", () => {
    const morphemes = extractKoreanMorphemes("갤럭시폰을");

    expect(morphemes).toContain("갤럭시폰");
    expect(morphemes).toContain("갤럭시");
    expect(morphemes).not.toContain("을");
  });

  test("handles sentence-level Korean agglutination heuristically", () => {
    const morphemes = extractKoreanMorphemes("삼성전자가 갤럭시폰을 발표했다");

    expect(morphemes).toContain("삼성전자");
    expect(morphemes).toContain("삼성");
    expect(morphemes).toContain("전자");
    expect(morphemes).toContain("갤럭시폰");
    expect(morphemes).toContain("발표했다");
  });

  test("returns an empty array for empty or whitespace input", () => {
    expect(extractKoreanMorphemes("")).toEqual([]);
    expect(extractKoreanMorphemes("   ")).toEqual([]);
  });
});

describe("detectScript", () => {
  test("detects single dominant scripts", () => {
    expect(detectScript("삼성")).toBe("hangul");
    expect(detectScript("hello")).toBe("latin");
    expect(detectScript("こんにちは")).toBe("hiragana");
    expect(detectScript("カタカナ")).toBe("katakana");
    expect(detectScript("北京大学")).toBe("han");
  });

  test("detects mixed scripts when no script is over half of counted chars", () => {
    expect(detectScript("Samsung 삼성")).toBe("mixed");
    expect(detectScript("한A")).toBe("mixed");
  });

  test("ignores spaces, punctuation, and numbers", () => {
    expect(detectScript("  삼성 123!!")).toBe("hangul");
    expect(detectScript("123 !!")).toBe("mixed");
  });
});

describe("normalizeForMatch", () => {
  test("normalizes NFC, lowercases Latin, and trims outer whitespace", () => {
    expect(normalizeForMatch("  CAFÉ  ")).toBe("café");
    expect(normalizeForMatch("  cafe\u0301  ")).toBe("café");
  });

  test("preserves meaningful internal Korean spaces and does not romanize", () => {
    expect(normalizeForMatch("  삼성 전자  ")).toBe("삼성 전자");
    expect(normalizeForMatch("Samsung 삼성")).toBe("samsung 삼성");
  });
});
