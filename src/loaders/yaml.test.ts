import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ValidationError } from "../errors";
import { loadProductSpec } from "./yaml";

function writeTempYaml(name: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "yaml-loader-"));
  const filePath = join(dir, name);
  writeFileSync(filePath, content, "utf8");
  return filePath;
}

describe("loadProductSpec", () => {
  test("loads fixtures/sample.yaml and returns a valid ProductSpec", async () => {
    const spec = await loadProductSpec("fixtures/sample.yaml");
    expect(spec.name).toBe("삼성 갤럭시 S25");
    expect(spec.aliases).toContain("Samsung");
    expect(spec.aliases).toContain("갤럭시");
    expect(spec.romanizations).toEqual(["Samsung", "Galaxy"]);
    expect(spec.category).toBe("smartphone");
    expect(spec.cited_domains).toContain("samsung.com");
    expect(spec.target_languages).toEqual(["ko", "en"]);
    expect(spec.target_audience).toContain("consumer");
  });

  test("throws ValidationError when file does not exist", async () => {
    let caught: unknown;
    try {
      await loadProductSpec("fixtures/does-not-exist.yaml");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).message).toContain("Failed to read");
  });

  test("throws ValidationError on malformed YAML", async () => {
    const filePath = writeTempYaml(
      "broken.yaml",
      "name: Sample\naliases: [unterminated\n",
    );

    let caught: unknown;
    try {
      await loadProductSpec(filePath);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).message).toContain(
      "Failed to parse YAML",
    );
  });

  test("throws ValidationError when required fields are missing", async () => {
    const filePath = writeTempYaml(
      "incomplete.yaml",
      ["name: Sample", "category: thing", "description: incomplete"].join("\n"),
    );

    let caught: unknown;
    try {
      await loadProductSpec(filePath);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    const err = caught as ValidationError;
    expect(err.message).toContain("Invalid ProductSpec");
    expect(err.path[0]).toBe(filePath);
    expect(err.path.length).toBeGreaterThan(1);
  });

  test("throws ValidationError when YAML is not a mapping", async () => {
    const filePath = writeTempYaml("scalar.yaml", "just a string\n");

    let caught: unknown;
    try {
      await loadProductSpec(filePath);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).message).toContain(
      "must be a YAML mapping",
    );
  });
});
