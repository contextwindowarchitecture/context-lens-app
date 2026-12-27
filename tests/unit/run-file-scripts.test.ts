// Runs the run-file scripts as commands and checks their exit codes and output.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { brokenFixture } from "./fixtures";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const temporary: string[] = [];
afterAll(() => {
  for (const dir of temporary) rmSync(dir, { recursive: true, force: true });
});

function run(script: string, ...args: string[]) {
  const result = spawnSync(process.execPath, [join(root, "scripts", script), ...args], {
    cwd: root,
    encoding: "utf8",
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

/** A temporary copy of the fixtures directory. */
function fixturesCopy() {
  const dir = mkdtempSync(join(tmpdir(), "context-lens-runs-"));
  temporary.push(dir);
  cpSync(join(root, "fixtures"), dir, { recursive: true });
  return dir;
}

describe("check-runs", () => {
  it("passes the fixtures: schema, invariants and index", () => {
    const { status, output } = run("check-runs.mjs", "fixtures");
    expect(output).toContain("schema  3 files valid");
    expect(output).toContain("index   up to date");
    expect(status).toBe(0);
  });

  it("fails the fixtures when recorded runs are required", () => {
    const { status, output } = run("check-runs.mjs", "--require-recorded", "fixtures");
    expect(status).toBe(1);
    expect(output).toContain(
      'provenance.cwa.kind: "assembled" is not allowed in a production build',
    );
    expect(output).toContain('provenance.pi.kind: "authored" is not allowed in a production build');
  });

  it("passes a directory with no run files", () => {
    const dir = mkdtempSync(join(tmpdir(), "context-lens-runs-"));
    temporary.push(dir);
    const { status, output } = run("check-runs.mjs", "--require-recorded", dir);
    expect(status).toBe(0);
    expect(output).toContain(`No run files in ${dir}.`);
  });

  it("passes the published run files, all of them recorded", () => {
    const { status, output } = run("check-runs.mjs", "--require-recorded", "public/runs");
    expect(output).toContain("cwa recorded, pi recorded");
    expect(output).not.toContain("is not allowed in a production build");
    expect(status).toBe(0);
  });

  it("fails a file the schema rejects, naming the field", () => {
    const dir = fixturesCopy();
    writeFileSync(
      join(dir, "overflow.run.json"),
      brokenFixture("overflow", (file) => delete file.assemblers[0].commit),
    );
    const { status, output } = run("check-runs.mjs", dir);
    expect(status).toBe(1);
    expect(output).toContain("overflow.run.json: assemblers[0].commit: is missing");
  });

  it("fails when the index does not match the run files", () => {
    const dir = fixturesCopy();
    const indexPath = join(dir, "index.json");
    writeFileSync(indexPath, readFileSync(indexPath, "utf8").replace("Overflow", "Renamed"));
    const stale = run("check-runs.mjs", dir);
    expect(stale.status).toBe(1);
    expect(stale.output).toContain("is out of date");

    expect(run("build-index.mjs", dir).status).toBe(0);
    expect(readFileSync(indexPath, "utf8")).toBe(
      readFileSync(join(root, "fixtures/index.json"), "utf8"),
    );
    expect(run("check-runs.mjs", dir).status).toBe(0);
  });

  it("rejects an unknown option", () => {
    expect(run("check-runs.mjs", "--skip", "fixtures").status).toBe(2);
  });
});

describe("generated code", () => {
  it("matches what the schemas generate", () => {
    const { status, output } = run("generate-runfile-code.mjs", "--check");
    expect(output).toContain("Generated files are up to date.");
    expect(status).toBe(0);
  });
});
