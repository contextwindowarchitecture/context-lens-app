// Structural rules of the data layer, checked against the source files.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const appDir = join(root, "app");

const sourceFiles = readdirSync(appDir, { recursive: true, encoding: "utf8" })
  .filter((name) => /\.(ts|tsx|js|mjs)$/.test(name))
  .map((name) => join(appDir, name));

const importPattern = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
const imports = (file: string) =>
  [...readFileSync(file, "utf8").matchAll(importPattern)].map((match) => match[1] ?? "");

/** Every module reachable from `entry` through relative imports, with the packages they import. */
function reachable(entry: string) {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [entry];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (files.has(file)) continue;
    files.add(file);
    for (const specifier of imports(file)) {
      if (!specifier.startsWith(".")) {
        packages.add(specifier);
        continue;
      }
      const base = resolve(dirname(file), specifier);
      const found = [base, `${base}.ts`, `${base}.tsx`].find((path) => sourceFiles.includes(path));
      if (found) queue.push(found);
    }
  }
  return { files, packages };
}

describe("data layer boundaries", () => {
  it("derive reaches no React module and no package at all", () => {
    const { files, packages } = reachable(join(appDir, "features/run/derive.ts"));
    expect(files.size).toBeGreaterThan(1);
    expect([...packages]).toEqual([]);
    for (const file of files) expect(file.endsWith(".tsx"), file).toBe(false);
  });

  it("no module outside lib/runfile parses JSON", () => {
    const parses = /JSON\s*\.\s*parse|\.json\s*\(\s*\)/;
    const offenders = sourceFiles
      .filter((file) => !file.startsWith(join(appDir, "lib/runfile/")))
      .filter((file) => parses.test(readFileSync(file, "utf8")))
      .map((file) => relative(root, file));
    expect(offenders).toEqual([]);
  });

  it("inside lib/runfile only the loader, the payload reader and the index reader parse JSON", () => {
    const parsers = sourceFiles
      .filter((file) => file.startsWith(join(appDir, "lib/runfile/")))
      .filter((file) => !file.includes("/generated/"))
      .filter((file) => /JSON\s*\.\s*parse/.test(readFileSync(file, "utf8")))
      .map((file) => relative(root, file));
    expect(parsers.sort()).toEqual([
      "app/lib/runfile/load.ts",
      "app/lib/runfile/payload.ts",
      // Reads index.json while the site is built; run files still go through the loader.
      "app/lib/runfile/runs.server.ts",
    ]);
  });
});
