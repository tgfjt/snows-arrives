import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";
import { voidPlugin } from "void";
import { voidSvelte } from "@void/svelte/plugin";
import { BASE } from "./scripts/base.ts";
import { manifest } from "./scripts/manifest.ts";

export default defineConfig({
  base: BASE,
  // 結晶を二度育てて比べる試験は、混みあう端末では五秒を超える
  test: { testTimeout: 30_000 },
  lint: {
    options: { typeAware: true, typeCheck: true },
    extends: [cloudflare],
    env: cloudflare.env,
    ignorePatterns: [...cloudflare.ignorePatterns, "**/dist/**", "**/.void/**", "**/.wrangler/**", "**/.cloudflare/**"],
    overrides: [
      {
        files: ["tests/**"],
        rules: {
          "no-console": "off",
          curly: "off",
          "quality/no-array-filter-map": "off",
          "typescript/unbound-method": "off",
        },
      },
      // IndexedDB から出てくる値は型を持たない。型を与える場所をこの 1 ファイルに閉じ込める
      { files: ["src/data/store.ts"], rules: { "typescript/no-unsafe-return": "off" } },
      {
        files: ["**/*.svelte"],
        rules: {
          "no-undef": "off",
          "prefer-const": "off",
          "unicorn/consistent-function-scoping": "off",
        },
      },
    ],
  },
  fmt: {
    printWidth: 120,
    ignorePatterns: [
      "db/migrations/meta/**",
      "**/*.md",
      "tests/skies/**",
      "public/places.json",
      "src/data/zones.json",
      ".void/**",
      "dist/**",
    ],
  },
  plugins: [voidPlugin(), voidSvelte(), manifest()],
});
