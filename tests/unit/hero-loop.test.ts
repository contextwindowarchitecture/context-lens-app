// The landing hero's loop is written as keyframe positions, which CSS cannot compute from tokens.
// These tests fail when the positions and the duration tokens stop agreeing.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const tokens = readFileSync("tokens/tokens.css", "utf8");
const css = readFileSync("app/features/pages/pages.module.css", "utf8");

/** A duration token's first declared value, in milliseconds. */
function milliseconds(name: string) {
  const match = new RegExp(`${name}:\\s*([\\d.]+)(ms|s);`).exec(tokens);
  if (!match) throw new Error(`${name} is not a duration token`);
  return Number(match[1]) * (match[2] === "s" ? 1000 : 1);
}

const loop = milliseconds("--cl-motion-hero-loop");
const keyframes = /@keyframes heroDrop\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
// Every keyframe position, in percent, in the order written.
const positions = [...keyframes.matchAll(/([\d.]+)%/g)].map((match) => Number(match[1]));

describe("the landing hero's loop", () => {
  it("has the positions rest, lifted and rest again", () => {
    expect(positions).toHaveLength(4);
    expect(positions[0]).toBe(0);
    expect(positions[3]).toBe(100);
  });

  it("fades out over the fast duration and drops in over the slow duration", () => {
    const [, lift = 0, lifted = 0] = positions;
    expect(((lifted - lift) / 100) * loop).toBeCloseTo(milliseconds("--cl-motion-duration-fast"));
    expect(((100 - lifted) / 100) * loop).toBeCloseTo(milliseconds("--cl-motion-duration-slow"));
  });

  it("no phase is longer than the slowest transition", () => {
    const slowest = milliseconds("--cl-motion-duration-slow");
    const [, lift = 0, lifted = 0] = positions;
    for (const share of [lifted - lift, 100 - lifted]) {
      expect((share / 100) * loop).toBeLessThanOrEqual(slowest + 1e-9);
    }
  });

  it("starts moving one lead time after the page loads", () => {
    const delay =
      /animation-delay:\s*calc\(var\(--cl-motion-hero-lead\) - ([\d.]+) \* var\(--cl-motion-hero-loop\)\)/.exec(
        css,
      );
    expect(delay).not.toBeNull();
    // The share of the loop that is skipped is the share spent at rest before the lift.
    expect(Number(delay?.[1]) * 100).toBeCloseTo(positions[1] ?? Number.NaN);
    expect(milliseconds("--cl-motion-hero-lead")).toBeLessThan(loop);
  });

  it("stops when the pause box is checked, under reduced motion by the global rule, and in print", () => {
    expect(css).toMatch(
      /\.heroVisual:has\(\.heroPause > input:checked\) \.heroDrop\s*\{\s*animation: none;/,
    );
    expect(css).toMatch(/@media print\s*\{\s*\.heroDrop\s*\{\s*animation: none;/);
    expect(readFileSync("app/styles/base.css", "utf8")).toMatch(
      /prefers-reduced-motion: reduce[\s\S]*animation-duration: 0s !important;[\s\S]*animation-iteration-count: 1 !important;/,
    );
  });
});
