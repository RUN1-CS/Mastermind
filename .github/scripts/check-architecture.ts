// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 RUN1-CS
//
// Enforces the module boundaries from the design specification (sections 6.2 and 19).

import { readdir, readFile } from "node:fs/promises";
import {
  dirname,
  extname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(
  fileURLToPath(new URL("../..", import.meta.url)),
);
const sourceExtensions = new Set([
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".vue",
]);
const databaseDrivers = new Set([
  "better-sqlite3",
  "mysql",
  "mysql2",
  "pg",
  "pg-boss",
  "postgres",
  "node-pg-migrate",
  "sqlite3",
]);
const errors = [];

function isWithin(directory, target) {
  const pathFromDirectory = relative(directory, target);
  return (
    pathFromDirectory === "" ||
    (pathFromDirectory !== ".." &&
      !pathFromDirectory.startsWith(`..${sep}`) &&
      !isAbsolute(pathFromDirectory))
  );
}

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (
      entry.isDirectory() &&
      ["dist", "node_modules", ".git"].includes(entry.name)
    ) {
      continue;
    }

    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(path)));
    else if (entry.isFile()) files.push(path);
  }

  return files;
}

const projects = [
  { name: "server", directory: resolve(repositoryRoot, "server") },
  { name: "web", directory: resolve(repositoryRoot, "web") },
  {
    name: "contracts",
    directory: resolve(repositoryRoot, "packages/contracts"),
  },
];

/** Bare imports of the specifiers a project must never use. */
const forbiddenPackages = {
  // The browser app never reaches the server's code or database.
  web: ["mastermind-api", "hono", "@hono/node-server", ...databaseDrivers],
  server: ["mastermind-web", "vue", "vue-router", "pinia"],
  // Contracts are schemas only: no framework, no driver, no app code.
  contracts: [
    "mastermind-api",
    "mastermind-web",
    "hono",
    "vue",
    ...databaseDrivers,
  ],
};

const serverDirectory = resolve(repositoryRoot, "server/src");
const dbDirectory = resolve(serverDirectory, "db");
const adaptersDirectory = resolve(serverDirectory, "adapters");
const integrationsDirectory = resolve(serverDirectory, "modules/integrations");
const testDirectory = resolve(serverDirectory, "test");

const specifierPattern =
  /\b(?:from\s*|import\s*\(\s*|import\s+)["']([^"']+)["']/g;

function importsIn(source) {
  return [...source.matchAll(specifierPattern)].map((match) => match[1]);
}

/** Specifiers loaded at run time: `import type` statements disappear when compiled. */
function runtimeImportsIn(source) {
  const withoutTypeImports = source.replace(
    /\bimport\s+type\b[^;]*?from\s*["'][^"']+["']/g,
    "",
  );
  return new Set(importsIn(withoutTypeImports));
}

for (const project of projects) {
  const files = await listFiles(project.directory);

  for (const file of files) {
    if (!sourceExtensions.has(extname(file))) continue;
    const source = await readFile(file, "utf8");
    const location = relative(repositoryRoot, file);

    const runtime = runtimeImportsIn(source);
    for (const specifier of importsIn(source)) {
      // 1. No relative import may cross into another project.
      if (specifier.startsWith(".")) {
        const importedPath = resolve(dirname(file), specifier);
        const otherProject = projects.find(
          (candidate) =>
            candidate.name !== project.name &&
            isWithin(candidate.directory, importedPath),
        );
        if (otherProject) {
          errors.push(
            `${location}: imports ${relative(repositoryRoot, importedPath)} across the ${project.name}/${otherProject.name} boundary. Share code through @mastermind/contracts.`,
          );
        }
        // 2. Provider adapters are reachable only through the integrations module.
        if (
          project.name === "server" &&
          isWithin(adaptersDirectory, importedPath) &&
          !isWithin(adaptersDirectory, file) &&
          !isWithin(integrationsDirectory, file) &&
          !file.endsWith(".spec.ts")
        ) {
          errors.push(
            `${location}: provider adapters may only be imported from server/src/modules/integrations.`,
          );
        }
        continue;
      }

      // 3. Forbidden packages per project (type-only imports are erased, so they are allowed).
      if (!runtime.has(specifier)) continue;
      const packageName = specifier.startsWith("@")
        ? specifier.split("/").slice(0, 2).join("/")
        : specifier.split("/")[0];
      if (forbiddenPackages[project.name]?.includes(packageName)) {
        errors.push(
          `${location}: ${project.name} must not import "${packageName}".`,
        );
      }

      // 4. Runtime PostgreSQL access stays in server/src/db (and the migration entry point).
      if (
        project.name === "server" &&
        (packageName === "pg" || packageName === "node-pg-migrate") &&
        !isWithin(dbDirectory, file) &&
        !/(^|\/)migrate\.ts$/.test(file) &&
        !file.endsWith(".spec.ts") &&
        !isWithin(testDirectory, file)
      ) {
        errors.push(
          `${location}: runtime PostgreSQL imports must stay in server/src/db.`,
        );
      }
    }
  }

  // 5. Manifests: no forbidden dependency may even be declared.
  const manifest = JSON.parse(
    await readFile(resolve(project.directory, "package.json"), "utf8"),
  );
  for (const group of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
  ]) {
    for (const dependency of Object.keys(manifest[group] ?? {})) {
      if (forbiddenPackages[project.name]?.includes(dependency)) {
        errors.push(
          `${relative(repositoryRoot, resolve(project.directory, "package.json"))}: ${project.name} must not depend on "${dependency}".`,
        );
      }
    }
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error(`::error::${error}`);
  process.exitCode = 1;
} else {
  console.log(
    "Boundaries hold: no cross-project imports, database drivers stay in server/src/db, adapters stay behind the integrations module, and contracts stay schema-only.",
  );
}
