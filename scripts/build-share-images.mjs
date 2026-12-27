// Captures the share pages of a build as 1200 by 630 PNG files, then removes the pages.
//
// Usage: node scripts/build-share-images.mjs [build-directory]
//
// client/share/<scenario>/<turn>/index.html  ->  client/og/<scenario>/<turn>.png
// client/share/landing/index.html            ->  client/og/landing.png
//
// The pages are drawn by Chromium through Playwright, so a picture is the page's own markup and
// styles. Requests are answered from the build directory; nothing is fetched from the network.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { chromium } from "@playwright/test";

const WIDTH = 1200;
const HEIGHT = 630;
// A name that resolves nowhere: every request for it is answered below.
const ORIGIN = "http://share.invalid";

const buildDirectory = process.argv[2] ?? "build";
const clientDirectory = resolve(buildDirectory, "client");
const shareDirectory = join(clientDirectory, "share");
const outputDirectory = join(clientDirectory, "og");

/** Every index.html under `directory`. */
function pages(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return pages(path);
    return entry.name === "index.html" ? [path] : [];
  });
}

/** The file a request path names inside the client directory, or undefined. */
function fileFor(pathname) {
  const path = resolve(clientDirectory, `.${decodeURIComponent(pathname)}`);
  if (path !== clientDirectory && !path.startsWith(clientDirectory + sep)) return undefined;
  const file = existsSync(path) && statSync(path).isDirectory() ? join(path, "index.html") : path;
  return existsSync(file) ? file : undefined;
}

/** Width and height from a PNG file's header. */
function pngSize(file) {
  const header = readFileSync(file).subarray(0, 24);
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

const sharePages = pages(shareDirectory).sort();
if (sharePages.length === 0) {
  console.error(`No share pages under ${shareDirectory}. Build the site first.`);
  process.exit(1);
}

const problems = [];
const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
    javaScriptEnabled: false,
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const file = url.origin === ORIGIN ? fileFor(url.pathname) : undefined;
    return file ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: "" });
  });

  const page = await context.newPage();
  for (const file of sharePages) {
    // share/overflow/4/index.html -> overflow/4
    const name = relative(shareDirectory, dirname(file)).split(sep).join("/");
    const output = join(outputDirectory, `${name}.png`);
    await page.goto(`${ORIGIN}/share/${name}/`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    if ((await page.locator("[data-share-card]").count()) !== 1) {
      problems.push(`share/${name}: the page has no share card`);
      continue;
    }
    mkdirSync(dirname(output), { recursive: true });
    await page.screenshot({ path: output, clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } });
    const size = pngSize(output);
    if (size.width !== WIDTH || size.height !== HEIGHT) {
      problems.push(`og/${name}.png: is ${size.width} by ${size.height}`);
    }
  }
} finally {
  await browser.close();
}

if (problems.length > 0) {
  console.error("Share images were not written:");
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}

rmSync(shareDirectory, { recursive: true });
console.log(
  `${sharePages.length} share image(s), ${WIDTH} by ${HEIGHT} -> ${relative(".", outputDirectory)}`,
);
