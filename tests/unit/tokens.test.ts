import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// tokens.css is kept in step with tokens.json by hand. These tests fail when
// one file is edited without the other.

type Json = string | number | { [key: string]: Json };
type TypeStyle = { size: number; line: number; weight: number; tracking: string; family: string };

const tokens = JSON.parse(readFileSync("tokens/tokens.json", "utf8")) as Record<string, Json>;
const css = readFileSync("tokens/tokens.css", "utf8");

// Declarations in the first :root block, which holds the dark theme.
const rootBlock = css.slice(css.indexOf(":root {"), css.indexOf('[data-theme="light"]'));
const declared = new Map(
  [...rootBlock.matchAll(/(--cl-[\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2]]),
);

function leaves(node: Json, path: string[]): Array<[string[], string | number]> {
  if (typeof node !== "object") return [[path, node]];
  return Object.entries(node).flatMap(([key, child]) => leaves(child, [...path, key]));
}

const customProperty = (path: string[]) => `--cl-${path.join("-").replaceAll(".", "_")}`;

function group(name: string): Json {
  const value = tokens[name];
  if (value === undefined) throw new Error(`tokens.json has no "${name}" group`);
  return value;
}

describe("tokens.css matches tokens.json", () => {
  it("declares every dark color with the same value", () => {
    const color = group("color") as { dark: Json };
    for (const [path, value] of leaves(color.dark, [])) {
      expect(declared.get(customProperty(path)), customProperty(path)).toBe(value);
    }
  });

  it("declares every space, radius, size, motion and focus token", () => {
    for (const name of ["space", "radius", "size", "motion", "focus"]) {
      for (const [path, value] of leaves(group(name), [name])) {
        const expected = typeof value === "number" ? `${value}px` : value;
        expect(declared.get(customProperty(path)), customProperty(path)).toBe(expected);
      }
    }
  });

  it("declares every opacity token", () => {
    for (const [path, value] of leaves(group("opacity"), ["opacity"])) {
      expect(declared.get(customProperty(path)), customProperty(path)).toBe(value);
    }
  });

  it("declares both font families, fallback families included", () => {
    const font = group("font") as { family: Record<string, string> };
    for (const [name, stack] of Object.entries(font.family)) {
      expect(declared.get(`--cl-font-${name}`)).toBe(stack);
      expect(stack).toContain("Fallback");
    }
  });

  it("declares every font weight", () => {
    const font = group("font") as { weight: Record<string, number> };
    for (const [name, weight] of Object.entries(font.weight)) {
      expect(declared.get(`--cl-font-weight-${name}`), name).toBe(String(weight));
    }
  });

  it("declares every type style as a font shorthand", () => {
    const font = group("font") as unknown as { style: Record<string, TypeStyle> };
    for (const [name, style] of Object.entries(font.style)) {
      const shorthand = `${style.weight} ${style.size}px/${style.line}px var(--cl-font-${style.family})`;
      expect(declared.get(`--cl-type-${name}`), name).toBe(shorthand);
      if (style.tracking !== "0") {
        expect(declared.get(`--cl-type-${name}-tracking`), name).toBe(style.tracking);
      }
    }
  });
});
