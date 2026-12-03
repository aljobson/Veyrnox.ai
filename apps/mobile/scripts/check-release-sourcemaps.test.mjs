import assert from "node:assert/strict";
import test from "node:test";

import { checkReleaseSourcemaps } from "./check-release-sourcemaps.mjs";

test("passes with a token and auto-upload on", () => {
  assert.equal(checkReleaseSourcemaps({ env: { SENTRY_AUTH_TOKEN: "x" } }).valid, true);
});

test("fails without a token", () => {
  const result = checkReleaseSourcemaps({ env: {} });
  assert.equal(result.valid, false);
  assert.match(result.problems[0], /SENTRY_AUTH_TOKEN/);
});

test("reads the token from .xcode.env.local", () => {
  assert.equal(checkReleaseSourcemaps({ env: {}, xcodeEnvLocal: 'export SENTRY_AUTH_TOKEN="abc"\n' }).valid, true);
});

test("fails when auto-upload is disabled or failures are allowed", () => {
  const env = { SENTRY_AUTH_TOKEN: "x", SENTRY_DISABLE_AUTO_UPLOAD: "true", SENTRY_ALLOW_FAILURE: "true" };
  assert.equal(checkReleaseSourcemaps({ env }).problems.length, 2);
});

test("the .xcode.env.local value wins over the shell, as Xcode sources it last", () => {
  const result = checkReleaseSourcemaps({ env: { SENTRY_AUTH_TOKEN: "x", SENTRY_DISABLE_AUTO_UPLOAD: "false" }, xcodeEnvLocal: "export SENTRY_DISABLE_AUTO_UPLOAD=true\n" });
  assert.equal(result.valid, false);
});

test("a file value can turn a shell setting off", () => {
  const result = checkReleaseSourcemaps({ env: { SENTRY_AUTH_TOKEN: "x", SENTRY_DISABLE_AUTO_UPLOAD: "true" }, xcodeEnvLocal: "export SENTRY_DISABLE_AUTO_UPLOAD=false\n" });
  assert.equal(result.valid, true);
});

test("a trailing shell comment does not hide an unsafe setting", () => {
  const xcodeEnvLocal = "export SENTRY_AUTH_TOKEN=a\nexport SENTRY_DISABLE_AUTO_UPLOAD=true # simulator only\nSENTRY_ALLOW_FAILURE=\"true\" # x\n";
  assert.equal(checkReleaseSourcemaps({ env: {}, xcodeEnvLocal }).problems.length, 2);
});
