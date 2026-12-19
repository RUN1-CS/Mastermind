// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 RUN1-CS
//
// Dependency policy for the pnpm workspace. Lockfile freshness itself is enforced by
// `pnpm install --frozen-lockfile`, which every CI job runs.

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(
  fileURLToPath(new URL("../..", import.meta.url)),
);
const dependencyGroups = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
];
const manifestPaths = [
  "package.json",
  "web/package.json",
  "server/package.json",
  "packages/contracts/package.json",
];
const errors = [];

const manifests = [];
for (const path of manifestPaths) {
  manifests.push({
    path,
    json: JSON.parse(await readFile(resolve(repositoryRoot, path), "utf8")),
  });
}

const root = manifests[0].json;
if (!/^pnpm@\d+\.\d+\.\d+$/.test(root.packageManager ?? "")) {
  errors.push(
    'package.json: "packageManager" must pin an exact pnpm version (for example pnpm@12.29.0).',
  );
}

const versionsByDependency = new Map();
for (const { path, json } of manifests) {
  if (json.private !== true) {
    errors.push(`${path}: workspace packages must be private.`);
  }
  if (path !== "package.json" && json.engines?.node !== root.engines?.node) {
    errors.push(`${path}: engines.node must match the root package.json.`);
  }

  for (const group of dependencyGroups) {
    for (const [name, range] of Object.entries(json[group] ?? {})) {
      if (name === "@mastermind/contracts") {
        if (range !== "workspace:*") {
          errors.push(
            `${path}: ${name} must use "workspace:*" (found "${range}").`,
          );
        }
        continue;
      }
      if (/^(link|file|git|github|https?):/.test(range)) {
        errors.push(
          `${path}: ${name} uses a non-registry specifier "${range}".`,
        );
      }
      if (range === "*" || range === "latest") {
        errors.push(`${path}: ${name} must not use "${range}".`);
      }
      const seen = versionsByDependency.get(name) ?? new Map();
      seen.set(range, [...(seen.get(range) ?? []), path]);
      versionsByDependency.set(name, seen);
    }
  }
}

// The same package should use the same range everywhere, so the lockfile resolves it once.
for (const [name, ranges] of versionsByDependency) {
  if (ranges.size > 1) {
    const detail = [...ranges]
      .map(([range, paths]) => `${range} (${paths.join(", ")})`)
      .join("; ");
    errors.push(`${name}: different ranges across packages: ${detail}`);
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error(`::error::${error}`);
  process.exitCode = 1;
} else {
  console.log(
    "Dependency policy holds: pinned pnpm, aligned ranges, workspace links only for contracts.",
  );
}
