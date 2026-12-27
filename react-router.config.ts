import type { Config } from "@react-router/dev/config";
import { buildDirectory } from "./build-mode.ts";

// Paths written to static HTML at build time. The placeholder receipt path
// becomes one path per turn of every run file when receipts are built.
const prerenderPaths = ["/", "/receipts/placeholder/1"];

export default {
  // No runtime server: the build output is static files only.
  ssr: false,
  buildDirectory,
  prerender: prerenderPaths,
} satisfies Config;
