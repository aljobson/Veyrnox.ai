import assert from "node:assert/strict";
import test from "node:test";

import {
  checkNativeVersionBump,
  isNativeAffectingPath,
  isNewerRuntime,
  requiresVersionBump,
  runtimeOf,
} from "./check-native-version-bump.mjs";

test("recognizes native-affecting mobile paths", () => {
  assert.equal(isNativeAffectingPath("apps/mobile/package-lock.json"), true);
  assert.equal(isNativeAffectingPath("apps/mobile/plugins/with-widget.js"), true);
  assert.equal(isNativeAffectingPath("apps/mobile/src/screens/Home.tsx"), false);
});

test("allows JavaScript-only changes without a version bump", () => {
  assert.equal(requiresVersionBump(["apps/mobile/src/screens/Home.tsx"]), false);
});

test("rejects a native change when the update cohort is unchanged", () => {
  const result = checkNativeVersionBump({
    paths: ["apps/mobile/package.json"],
    baseVersion: "1.0.1",
    headVersion: "1.0.1",
  });

  assert.equal(result.valid, false);
  assert.deepEqual(result.nativePaths, ["apps/mobile/package.json"]);
});

test("allows a native change when the update cohort is bumped", () => {
  const result = checkNativeVersionBump({
    paths: ["apps/mobile/modules/smart-cut/index.ts"],
    baseVersion: "1.0.0",
    headVersion: "1.0.1",
  });

  assert.equal(result.valid, true);
  assert.equal(result.versionChanged, true);
});

test("reads the cohort from an explicit runtimeVersion, or the app version under the old policy", () => {
  assert.equal(runtimeOf({ expo: { version: "1.0.0", runtimeVersion: "1.0.24" } }), "1.0.24");
  assert.equal(runtimeOf({ expo: { version: "1.0.23", runtimeVersion: { policy: "appVersion" } } }), "1.0.23");
  assert.equal(runtimeOf({ expo: { version: "1.0.0", runtimeVersion: { policy: "fingerprint" } } }), null);
  assert.equal(runtimeOf({}), null);
});

test("the cohort only moves forward", () => {
  assert.equal(isNewerRuntime("1.0.23", "1.0.24"), true);
  assert.equal(isNewerRuntime("1.0.9", "1.0.10"), true);
  assert.equal(isNewerRuntime("1.0.24", "1.1.0"), true);
  for (const head of ["1.0.24", "1.0.0", "1.0.3", "latest", "1.0"]) assert.equal(isNewerRuntime("1.0.24", head), false, head);
});

test("rejects a native change that moves the cohort back", () => {
  assert.equal(checkNativeVersionBump({ paths: ["apps/mobile/package.json"], baseVersion: "1.0.24", headVersion: "1.0.0" }).valid, false);
});
