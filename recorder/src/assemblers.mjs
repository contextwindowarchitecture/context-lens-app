// Runs one snapshot through the four CWA assemblers, each in its own process, and compares what
// they return. Each assembler is a clean git checkout under one folder, built here from its HEAD.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const adapters = join(dirname(fileURLToPath(import.meta.url)), "..", "adapters");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function git(checkout, ...args) {
  return execFileSync("git", ["-C", checkout, ...args], { encoding: "utf8" }).trim();
}

/** `git@github.com:org/name.git` and `https://github.com/org/name` both become the https form. */
function repositoryUrl(checkout) {
  const origin = git(checkout, "remote", "get-url", "origin");
  const match = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(origin);
  if (!match) throw new Error(`${checkout}: origin ${origin} is not a GitHub repository.`);
  return `https://github.com/${match[1]}/${match[2]}`;
}

function build(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed in ${cwd}:\n${result.stderr}`);
  }
}

const tomlField = (text, name) => new RegExp(`^${name} = "([^"]+)"`, "m").exec(text)?.[1];

/**
 * Builds the four adapters and returns the assemblers in run-file order. The first is the
 * reference, whose trace the run file stores.
 *
 * `source` is the folder that holds `assembler-python`, `assembler-typescript`, `assembler-rust`
 * and `assembler-go`. `binDir` receives the Go and Rust binaries. A checkout with uncommitted
 * changes is refused, because the commit recorded for it would not describe what ran.
 */
export function prepareAssemblers({ source, binDir }) {
  mkdirSync(binDir, { recursive: true });
  const checkout = (name) => {
    const path = join(source, name);
    if (!existsSync(join(path, ".git"))) throw new Error(`${path} is not a git checkout.`);
    if (git(path, "status", "--porcelain")) throw new Error(`${path} has uncommitted changes.`);
    return path;
  };

  const python = checkout("assembler-python");
  build("uv", ["sync", "--quiet", "--frozen"], python);
  const pyproject = readFileSync(join(python, "pyproject.toml"), "utf8");

  const typescript = checkout("assembler-typescript");
  build("pnpm", ["install", "--frozen-lockfile", "--silent"], typescript);
  build("pnpm", ["run", "--silent", "build"], typescript);
  const tsPackage = JSON.parse(readFileSync(join(typescript, "package.json"), "utf8"));

  const rust = checkout("assembler-rust");
  build("cargo", ["build", "--quiet", "--release", "--example", "adapter"], rust);
  copyFileSync(join(rust, "target/release/examples/adapter"), join(binDir, "adapter-rust"));
  const cargo = readFileSync(join(rust, "Cargo.toml"), "utf8");

  const go = checkout("assembler-go");
  build("go", ["build", "-mod=vendor", "-o", join(binDir, "adapter-go"), "./cmd/adapter"], go);
  const goModule = /^module (\S+)/m.exec(readFileSync(join(go, "go.mod"), "utf8"))[1];

  const describe = (path) => ({
    commit: git(path, "rev-parse", "HEAD"),
    repository: repositoryUrl(path),
  });
  return [
    {
      id: "python",
      short: "PY",
      name: "Python",
      package: tomlField(pyproject, "name"),
      version: tomlField(pyproject, "version"),
      ...describe(python),
      command: [
        "uv",
        "run",
        "--quiet",
        "--frozen",
        "--project",
        python,
        "python",
        join(adapters, "python_adapter.py"),
      ],
    },
    {
      id: "typescript",
      short: "TS",
      name: "TypeScript",
      package: tsPackage.name,
      version: tsPackage.version,
      ...describe(typescript),
      command: [
        "node",
        join(adapters, "typescript_adapter.mjs"),
        join(typescript, "dist/index.js"),
      ],
    },
    {
      id: "rust",
      short: "RS",
      name: "Rust",
      package: tomlField(cargo, "name"),
      version: tomlField(cargo, "version"),
      ...describe(rust),
      command: [join(binDir, "adapter-rust")],
    },
    {
      id: "go",
      short: "GO",
      name: "Go",
      package: goModule,
      // The Go module has no version of its own; its tag names the release.
      version: git(go, "describe", "--tags", "--always"),
      ...describe(go),
      command: [join(binDir, "adapter-go")],
    },
  ];
}

/** A trace without the fields that differ between runs of the same snapshot. */
export function comparableTrace(trace) {
  const { trace_id: _id, timings: _timings, ...rest } = trace;
  if (rest.recovery && typeof rest.recovery === "object") {
    const { detail: _detail, ...recovery } = rest.recovery;
    rest.recovery = recovery;
  }
  return rest;
}

const canonical = (value) =>
  JSON.stringify(value, (_key, inner) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : inner,
  );

/**
 * Assembles `snapshotBytes` with every assembler and checks that they agree: identical payload
 * bytes, the payload hash each trace records equal to the SHA-256 of those bytes, and identical
 * traces once the volatile fields are set aside. Throws on any disagreement.
 *
 * Returns the reference trace, the payload bytes (null when refused) and the per-assembler results
 * in the run file's form.
 */
export function assembleWithAll(assemblers, snapshotBytes) {
  const runs = assemblers.map((assembler) => {
    const [command, ...args] = assembler.command;
    const result = spawnSync(command, args, { input: snapshotBytes, maxBuffer: 256 * 1024 * 1024 });
    if (result.status !== 0) {
      throw new Error(
        `${assembler.name} assembler exited with ${result.status}: ${result.stderr.toString().slice(0, 2000)}`,
      );
    }
    const output = JSON.parse(result.stdout.toString("utf8"));
    return {
      assembler,
      payload: output.payload === null ? null : Buffer.from(output.payload, "base64"),
      trace: output.trace,
    };
  });

  const [reference] = runs;
  const referenceTrace = canonical(comparableTrace(reference.trace));
  const assemblerResults = {};
  for (const run of runs) {
    const { name } = run.assembler;
    const refused = run.trace.refused.bool;
    if (refused !== (run.payload === null))
      throw new Error(`${name}: payload and refusal disagree.`);
    if (!refused && sha256(run.payload) !== run.trace.result.hash) {
      throw new Error(`${name}: the trace's hash is not the SHA-256 of its payload.`);
    }
    const samePayload =
      refused === reference.trace.refused.bool &&
      (refused || Buffer.compare(run.payload, reference.payload) === 0);
    if (!samePayload)
      throw new Error(`${name}: payload differs from ${reference.assembler.name}'s.`);
    const traceEqualsReference = canonical(comparableTrace(run.trace)) === referenceTrace;
    if (!traceEqualsReference)
      throw new Error(`${name}: trace differs from ${reference.assembler.name}'s.`);
    assemblerResults[run.assembler.id] = {
      outcome: refused ? "refused" : "assembled",
      hash: run.trace.result?.hash ?? null,
      inputTokens: run.trace.result?.input_tokens ?? null,
      refusedReason: run.trace.refused.reason,
      snapshotDigest: run.trace.context.snapshot_digest,
      traceEqualsReference,
    };
  }
  return { trace: reference.trace, payload: reference.payload, assemblerResults };
}
