// Writes the Content-Security-Policy for HTML documents after a build, and
// fails when a generated page would violate it. No dependencies.
//
// Usage: node scripts/build-csp.mjs [build-directory]
//
// The policy allows no inline script except the ones in the client-rendered
// fallback page, which are allowed by hash. Every other page must contain no
// inline script. No page may contain inline styles.

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const FALLBACK_PAGE = "__spa-fallback.html";

const buildDirectory = process.argv[2] ?? "build";
const clientDirectory = join(buildDirectory, "client");
const outputFile = join(buildDirectory, "csp", "document-policy.txt");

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
