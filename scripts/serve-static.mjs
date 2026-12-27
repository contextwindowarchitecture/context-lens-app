// Serves a directory of static files, resolving paths the way the production
// web server does. Used by the browser tests. No dependencies.
//
// Usage: node scripts/serve-static.mjs <directory> <port> [--csp-file <path>]
//
// With --csp-file, every response carries the policy in that file as its
// Content-Security-Policy header.

import { readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";

const CONTENT_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".data": "text/x-script; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

const [directory, portArgument, ...flags] = process.argv.slice(2);
if (!directory || !portArgument) {
  console.error("usage: serve-static.mjs <directory> <port> [--csp-file <path>]");
  process.exit(1);
}
const root = resolve(directory);
const port = Number(portArgument);
const cspFile = flags[flags.indexOf("--csp-file") + 1];
const contentSecurityPolicy = flags.includes("--csp-file")
  ? readFileSync(cspFile, "utf8").trim()
  : undefined;

async function isFile(path) {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

// The same order as the production server: the file, its directory index,
// the path with .html, then the client-rendered fallback page.
async function resolveFile(pathname) {
  const relative = normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, "");
  const target = join(root, relative);
  if (target !== root && !target.startsWith(root + sep)) return undefined;
  const candidates = [target, join(target, "index.html"), `${target}.html`];
  // A missing asset is a 404, never the fallback page.
  if (!pathname.startsWith("/assets/")) candidates.push(join(root, "__spa-fallback.html"));
  for (const candidate of candidates) {
    if (await isFile(candidate)) return candidate;
  }
  return undefined;
}

const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  if (pathname === "/healthz") {
    response.writeHead(200, { "Content-Type": "text/plain" }).end("ok\n");
    return;
  }
  let file;
  try {
    file = await resolveFile(pathname);
  } catch {
    file = undefined;
  }
  if (!file) {
    response.writeHead(404, { "Content-Type": "text/plain" }).end("Not found\n");
    return;
  }
  const headers = {
    "Content-Type": CONTENT_TYPES[extname(file)] ?? "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
  };
  if (contentSecurityPolicy) headers["Content-Security-Policy"] = contentSecurityPolicy;
  response.writeHead(200, headers).end(await readFile(file));
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Serving ${root} at http://127.0.0.1:${port}`);
});
