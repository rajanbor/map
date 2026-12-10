// Flat ESLint config for the workspace: typescript-eslint recommended, applied
// to source and tests in every package. Style/formatting is left to
// .editorconfig; lint catches correctness issues.
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/.vercel/**", "**/coverage/**", "**/node_modules/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["apps/registry/public/**/*.js"],
    languageOptions: { globals: Object.fromEntries(["AbortController", "CSS", "DOMParser", "FormData", "ResizeObserver", "TextDecoder", "URL", "btoa", "addEventListener", "clearTimeout", "document", "fetch", "getComputedStyle", "getSelection", "history", "localStorage", "location", "matchMedia", "navigator", "requestAnimationFrame", "setTimeout"].map((name) => [name, "readonly"])) },
  },
  {
    files: ["**/*.mjs"],
    languageOptions: { globals: Object.fromEntries(["AbortSignal", "URL", "console", "fetch", "process"].map((name) => [name, "readonly"])) },
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
);
