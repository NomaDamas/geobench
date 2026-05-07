import { readFile } from "node:fs/promises";

import { load as parseYaml } from "js-yaml";
import { ZodError } from "zod";

import { ValidationError } from "../errors";
import { ProductSpec } from "../types/product";

export async function loadProductSpec(filePath: string): Promise<ProductSpec> {
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (cause) {
    throw new ValidationError(`Failed to read product spec file: ${filePath}`, {
      path: [filePath],
      received: undefined,
      cause,
    });
  }

  let parsed: unknown;
  try {
    parsed = parseYaml(raw);
  } catch (cause) {
    throw new ValidationError(
      `Failed to parse YAML at ${filePath}: ${(cause as Error)?.message ?? "unknown"}`,
      {
        path: [filePath],
        received: raw,
        cause,
      },
    );
  }

  if (parsed === null || parsed === undefined || typeof parsed !== "object") {
    throw new ValidationError(
      `Product spec at ${filePath} must be a YAML mapping`,
      {
        path: [filePath],
        received: parsed,
      },
    );
  }

  try {
    return ProductSpec.parse(parsed);
  } catch (cause) {
    if (cause instanceof ZodError) {
      const issuePath =
        cause.issues[0]?.path.map((segment) => String(segment)) ?? [];
      const summary = cause.issues
        .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
        .join("; ");
      throw new ValidationError(
        `Invalid ProductSpec in ${filePath}: ${summary}`,
        {
          path: [filePath, ...issuePath],
          received: parsed,
          cause,
        },
      );
    }
    throw new ValidationError(`Invalid ProductSpec in ${filePath}`, {
      path: [filePath],
      received: parsed,
      cause,
    });
  }
}
