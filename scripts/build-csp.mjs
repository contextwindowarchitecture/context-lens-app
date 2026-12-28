// Writes the Content-Security-Policy for HTML documents after a build, and
// fails when a generated page would violate it. No dependencies.
//
// Usage: node scripts/build-csp.mjs [build-directory]
//
// Also writes the policy for the verification worker's script, the one file
// that is served with a policy of its own, and nginx-policy.conf, which holds
// both policies as an nginx `map` for the container image.
//
// The policy allows no inline script except the ones in the client-rendered
// fallback page, which are allowed by hash. Every other page must contain no
// inline script. No page may contain inline styles.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const FALLBACK_PAGE = "__spa-fallback.html";

const buildDirectory = process.argv[2] ?? "build";
const clientDirectory = join(buildDirectory, "client");
const outputFile = join(buildDirectory, "csp", "document-policy.txt");
const workerOutputFile = join(buildDirectory, "csp", "worker-policy.txt");
const nginxOutputFile = join(buildDirectory, "csp", "nginx-policy.conf");

// The verification worker's script. The web server sends WORKER_POLICY with this file and with no other.
const WORKER_SCRIPT = /^verify-worker-[\w-]+\.js$/;
// The assembler in the worker compiles its schema validators when it loads, which needs 'unsafe-eval'.
// The worker loads its own chunks and nothing else: no fetch, no styles, no images.
const WORKER_POLICY = "default-src 'none'; script-src 'self' 'unsafe-eval'";

function htmlFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return htmlFiles(path);
    return entry.name.endsWith(".html") ? [path] : [];
  });
}

// The text of every script element that has no src attribute.
function inlineScripts(html) {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(([, attributes]) => !/\bsrc\s*=/i.test(attributes))
    .map(([, , text]) => text);
}

const hashSource = (text) =>
  `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;

const problems = [];
const scriptHashes = new Set();
let fallbackFound = false;

for (const file of htmlFiles(clientDirectory)) {
  const name = relative(clientDirectory, file);
  const html = readFileSync(file, "utf8");
  const scripts = inlineScripts(html);

  if (name === FALLBACK_PAGE) {
    fallbackFound = true;
    for (const script of scripts) scriptHashes.add(hashSource(script));
  } else if (scripts.length > 0) {
    problems.push(
      `${name}: ${scripts.length} inline script(s). Set handle.staticPage on its route.`,
    );
  }
  if (/<style\b/i.test(html) || /\sstyle\s*=\s*["']/i.test(html)) {
    problems.push(`${name}: inline style. Use a class and a stylesheet.`);
  }
}

if (!fallbackFound) problems.push(`${FALLBACK_PAGE} was not found in ${clientDirectory}.`);

const assetsDirectory = join(clientDirectory, "assets");
const workerScripts = existsSync(assetsDirectory)
  ? readdirSync(assetsDirectory).filter((name) => WORKER_SCRIPT.test(name))
  : [];
if (workerScripts.length !== 1) {
  problems.push(
    `assets/: expected one verification worker script (verify-worker-<hash>.js), found ${workerScripts.length}.`,
  );
}

if (problems.length > 0) {
  console.error("The build does not satisfy the Content-Security-Policy:");
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}

const policy = [
  "default-src 'self'",
  `script-src ${["'self'", ...[...scriptHashes].sort()].join(" ")}`,
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

mkdirSync(join(buildDirectory, "csp"), { recursive: true });
writeFileSync(outputFile, `${policy}\n`);
console.log(`Content-Security-Policy with ${scriptHashes.size} script hash(es) -> ${outputFile}`);
writeFileSync(workerOutputFile, `${WORKER_POLICY}\n`);
console.log(`Worker policy for assets/${workerScripts[0]} -> ${workerOutputFile}`);

// nginx: $csp is the worker policy for the worker's script and the document policy for every
// other path. A policy is placed in a double-quoted nginx string, so it must hold none of the
// characters nginx reads inside one.
for (const value of [policy, WORKER_POLICY]) {
  if (/["\\$\n]/.test(value)) {
    console.error(`A policy holds a character that an nginx string cannot carry: ${value}`);
    process.exit(1);
  }
}
writeFileSync(
  nginxOutputFile,
  [
    "# Written by scripts/build-csp.mjs. Do not edit.",
    "map $uri $csp {",
    `  default "${policy}";`,
    `  "~^/assets/verify-worker-[\\w-]+\\.js$" "${WORKER_POLICY}";`,
    "}",
    "",
  ].join("\n"),
);
console.log(`Both policies as an nginx map -> ${nginxOutputFile}`);
