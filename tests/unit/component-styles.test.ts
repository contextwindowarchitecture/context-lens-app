// Component styles take every color, size and duration from the tokens, and no component sets a
// style attribute. Checked against the source files.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const files = (extension: string) =>
  readdirSync("app", { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(extension))
    .map((name) => join("app", name));

const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

// Declarations of each stylesheet, as [file, property, value].
const declarations = files(".css").flatMap((file) =>
  [...withoutComments(readFileSync(file, "utf8")).matchAll(/([\w-]+)\s*:\s*([^;{}]+);/g)].map(
    (match) => [file, match[1] ?? "", (match[2] ?? "").trim()] as const,
  ),
);

/** The value with every `var(--cl-…)` reference removed: what is left was written by hand. */
const literalPart = (value: string) => value.replace(/var\(--[\w-]+(?:,\s*[^()]*)?\)/g, "");

const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\(/i;
// A length with an absolute or font-relative unit. Percentages, fractions and zero are layout
// ratios, and vh is the viewport; none of them is a design size.
const SIZE = /\b\d*\.?\d+(?:px|rem|em|pt|ch|ex)\b/;
// "0s" states that a property changes at once; every other duration is a token.
const DURATION = /\b(?!0s\b)\d*\.?\d+m?s\b/;

describe("the literal patterns", () => {
  it("match hand-written values and pass token references", () => {
    expect(COLOR.test(literalPart("1px solid #27272a"))).toBe(true);
    expect(COLOR.test(literalPart("rgba(0, 0, 0, 0.5)"))).toBe(true);
    expect(SIZE.test(literalPart("0 2px"))).toBe(true);
    expect(SIZE.test(literalPart("1.5rem"))).toBe(true);
    expect(DURATION.test(literalPart("opacity 150ms ease-out"))).toBe(true);
    expect(DURATION.test(literalPart("width 0.2s"))).toBe(true);
    const tokens = "var(--cl-size-border) solid var(--cl-border-default)";
    for (const pattern of [COLOR, SIZE, DURATION])
      expect(pattern.test(literalPart(tokens))).toBe(false);
    expect(DURATION.test(literalPart("visibility 0s var(--cl-motion-tooltip-delay)"))).toBe(false);
    expect(SIZE.test(literalPart("calc(100% + 2 * var(--cl-size-marker-overshoot))"))).toBe(false);
  });
});

describe("component styles", () => {
  it("finds the stylesheets", () => {
    expect(files(".module.css").length).toBeGreaterThan(15);
    expect(declarations.length).toBeGreaterThan(500);
  });

  it("use no color literal", () => {
    const offenders = declarations.filter(([, , value]) => COLOR.test(literalPart(value)));
    expect(offenders).toEqual([]);
  });

  it("use no size literal", () => {
    const offenders = declarations.filter(([, , value]) => SIZE.test(literalPart(value)));
    expect(offenders).toEqual([]);
  });

  it("use no duration literal", () => {
    const offenders = declarations.filter(([, , value]) => DURATION.test(literalPart(value)));
    expect(offenders).toEqual([]);
  });

  it("no component sets a style attribute", () => {
    const offenders = files(".tsx").filter((file) =>
      /\bstyle\s*=\s*[{"']/.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("every token a stylesheet names is declared", () => {
    const tokens = new Set(
      [...readFileSync("tokens/tokens.css", "utf8").matchAll(/(--cl-[\w-]+)\s*:/g)].map(
        (match) => match[1],
      ),
    );
    const unknown = declarations.flatMap(([file, , value]) =>
      [...value.matchAll(/var\((--cl-[\w-]+)/g)]
        .map((match) => match[1])
        .filter((name) => !tokens.has(name))
        .map((name) => `${file}: ${name}`),
    );
    expect(unknown).toEqual([]);
  });
});
