// Bundles the API for production. The shared contracts package is TypeScript source,
// so it is bundled in; every real dependency stays external and is installed in the image.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
const external = Object.keys(pkg.dependencies ?? {});

await build({
  entryPoints: {
    index: "src/index.ts",
    migrate: "src/migrate.ts",
    "admin-cli": "src/admin-cli.ts",
  },
  outdir: "dist",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  external,
  logLevel: "info",
});
