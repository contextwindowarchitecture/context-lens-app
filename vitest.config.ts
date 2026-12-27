import { defineConfig } from "vitest/config";

// Unit tests run in Node without the React Router plugin.
export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
