#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const NATIVE_EXACT_PATHS = new Set([
  "apps/mobile/app.json",
  "apps/mobile/app.config.js",
  "apps/mobile/eas.json",
  "apps/mobile/package.json",
  "apps/mobile/package-lock.json",
]);

const NATIVE_PATH_PREFIXES = [
  "apps/mobile/android/",
  "apps/mobile/ios/",
  "apps/mobile/modules/",
  "apps/mobile/plugins/",
];

export function isNativeAffectingPath(path) {
  return (
    NATIVE_EXACT_PATHS.has(path) ||
    NATIVE_PATH_PREFIXES.some((prefix) => path.startsWith(prefix))
  );
}

export function requiresVersionBump(paths) {
  return paths.some(isNativeAffectingPath);
}

function git(repoRoot, args) {
  return execFileSync("git", args, {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

// The update cohort an installed app belongs to (ADR-0369 amendment 1). Before the amendment it was the app version.
export function runtimeOf(config) {
  const { runtimeVersion, version } = config?.expo ?? {};
  const runtime = runtimeVersion?.policy === "appVersion" ? version : runtimeVersion;
  return typeof runtime === "string" && runtime.length > 0 ? runtime : null;
}

// Cohorts only move forward: going back would offer an older app's updates to a newer native build.
export function isNewerRuntime(base, head) {
  if (![base, head].every((value) => /^\d+(\.\d+){2}$/.test(value))) return false;
  const [a, b] = [base, head].map((value) => value.split(".").map(Number));
  const at = b.findIndex((part, index) => part !== a[index]);
  return at !== -1 && b[at] > a[at];
}

function runtimeAt(repoRoot, ref) {
  const runtime = runtimeOf(JSON.parse(git(repoRoot, ["show", `${ref}:apps/mobile/app.json`])));
  if (!runtime) throw new Error(`apps/mobile/app.json at ${ref} has no runtimeVersion`);
  return runtime;
}

export function checkNativeVersionBump({ paths, baseVersion, headVersion }) {
  const nativePaths = paths.filter(isNativeAffectingPath);
  return {
    nativePaths,
    versionChanged: baseVersion !== headVersion,
    valid: nativePaths.length === 0 || isNewerRuntime(baseVersion, headVersion),
  };
}

function main() {
  const [baseRef, headRef = "HEAD"] = process.argv.slice(2);
  if (!baseRef) {
    console.error("Usage: check-native-version-bump.mjs <base-ref> [head-ref]");
    process.exitCode = 2;
    return;
  }

  const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
  const paths = git(repoRoot, ["diff", "--name-only", `${baseRef}...${headRef}`])
    .split("\n")
    .filter(Boolean);

  if (!requiresVersionBump(paths)) {
    console.log("No native-affecting mobile files changed.");
    return;
  }

  const baseVersion = runtimeAt(repoRoot, baseRef);
  const headVersion = runtimeAt(repoRoot, headRef);
  const result = checkNativeVersionBump({ paths, baseVersion, headVersion });

  if (!result.valid) {
    console.error(
      `Native-affecting mobile files changed without moving expo.runtimeVersion past ${baseVersion}.`,
    );
    for (const path of result.nativePaths) console.error(`- ${path}`);
    console.error("Raise expo.runtimeVersion in apps/mobile/app.json (and otaUpdatesConfig.test.ts) before merging. Leave expo.version alone.");
    process.exitCode = 1;
    return;
  }

  console.log(
    `Native mobile change is paired with expo.runtimeVersion ${baseVersion} -> ${headVersion}.`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
