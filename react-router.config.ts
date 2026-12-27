import type { Config } from "@react-router/dev/config";
import { buildDirectory, listTurns } from "./build-mode.ts";

// One receipt page and one share page per turn of every run file.
const turnPaths = listTurns().flatMap(({ scenarioId, turn }) => {
  const id = encodeURIComponent(scenarioId);
  return [`/receipts/${id}/${turn}`, `/share/${id}/${turn}`];
});

export default {
  // No runtime server: the build output is static files only.
  ssr: false,
  buildDirectory,
  // Paths written to static HTML at build time. The share pages exist to be captured as pictures;
  // scripts/build-share-images.mjs removes them from the output afterwards.
  prerender: ["/", "/scenarios", "/receipts", "/share/landing", ...turnPaths],
} satisfies Config;
