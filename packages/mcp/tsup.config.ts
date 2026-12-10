import { defineConfig } from "tsup";

export default defineConfig({
  entry: { "map-mcp": "src/bin.ts" },
  format: ["esm"],
  target: "node20",
  platform: "node",
  sourcemap: true,
  clean: true,
});
