import { disassemble } from "es-hangul";

export type Script =
  | "latin"
  | "hangul"
  | "hiragana"
  | "katakana"
  | "han"
  | "mixed";

const PARTICLES = [
  "에서",
  "으로",
  "까지",
  "부터",
  "을",
  "를",
  "이",
  "가",
  "은",
  "는",
  "의",
  "에",
  "로",
  "와",
  "과",
  "도",
  "만",
] as const;

const KNOWN_COMPOUND_PARTS = new Set([
  "갤럭시",
  "폰",
  "삼성",
  "전자",
  "아이폰",
  "애플",
  "서울",
  "한국",
]);

export function normalizeForMatch(text: string): string {
  return text.normalize("NFC").trim().toLocaleLowerCase("en-US");
}

export function containsCharLevel(haystack: string, needle: string): boolean {
  return haystack.normalize("NFC").includes(needle.normalize("NFC"));
}

export function decomposeHangul(text: string): string {
  return disassemble(text.normalize("NFC"));
}

export function extractKoreanMorphemes(text: string): string[] {
  const normalized = text.normalize("NFC").trim();

  if (normalized.length === 0) {
    return [];
  }

  const stems = normalized
    .split(/\s+/u)
    .flatMap((token) => stripParticles(token))
    .filter((stem) => stem.length > 0);

  return [
    ...new Set(stems.flatMap((stem) => [stem, ...splitCompoundNoun(stem)])),
  ];
}

export function detectScript(text: string): Script {
  const counts: Record<Exclude<Script, "mixed">, number> = {
    latin: 0,
    hangul: 0,
    hiragana: 0,
    katakana: 0,
    han: 0,
  };

  let total = 0;

  for (const char of text.normalize("NFC")) {
    const script = getScript(char);

    if (script === undefined) {
      continue;
    }

    counts[script] += 1;
    total += 1;
  }

  if (total === 0) {
    return "mixed";
  }

  if (Object.values(counts).filter((count) => count > 0).length > 1) {
    return "mixed";
  }

  const dominant = Object.entries(counts).reduce(
    (best, current) => (current[1] > best[1] ? current : best),
    ["latin", 0] as [Exclude<Script, "mixed">, number],
  );

  return dominant[1] / total > 0.5
    ? (dominant[0] as Exclude<Script, "mixed">)
    : "mixed";
}

function stripParticles(token: string): string[] {
  for (const particle of PARTICLES) {
    if (token.endsWith(particle) && token.length > particle.length) {
      return [token.slice(0, -particle.length)];
    }
  }

  return [token];
}

function splitCompoundNoun(stem: string): string[] {
  const compounds = new Set<string>();

  for (let index = 1; index < stem.length; index += 1) {
    const left = stem.slice(0, index);
    const right = stem.slice(index);

    if (KNOWN_COMPOUND_PARTS.has(left) && KNOWN_COMPOUND_PARTS.has(right)) {
      compounds.add(left);
      compounds.add(right);
    }
  }

  if (stem.length > 4 && isHangulOnly(stem)) {
    const midpoint = Math.ceil(stem.length / 2);
    compounds.add(stem.slice(0, midpoint));
    compounds.add(stem.slice(midpoint));
  }

  return [...compounds].filter((part) => part.length > 0);
}

function isHangulOnly(text: string): boolean {
  return [...text].every((char) => getScript(char) === "hangul");
}

function getScript(char: string): Exclude<Script, "mixed"> | undefined {
  const codePoint = char.codePointAt(0);

  if (codePoint === undefined) {
    return undefined;
  }

  if (
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
    (codePoint >= 0x1100 && codePoint <= 0x11ff) ||
    (codePoint >= 0x3130 && codePoint <= 0x318f)
  ) {
    return "hangul";
  }

  if (codePoint >= 0x3040 && codePoint <= 0x309f) {
    return "hiragana";
  }

  if (codePoint >= 0x30a0 && codePoint <= 0x30ff) {
    return "katakana";
  }

  if (
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff)
  ) {
    return "han";
  }

  if (
    (codePoint >= 0x41 && codePoint <= 0x5a) ||
    (codePoint >= 0x61 && codePoint <= 0x7a) ||
    (codePoint >= 0x00c0 && codePoint <= 0x024f)
  ) {
    return "latin";
  }

  return undefined;
}
