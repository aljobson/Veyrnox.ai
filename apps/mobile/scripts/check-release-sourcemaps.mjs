// Run before a Release archive (TestFlight/App Store). A crash report is only readable if the build
// uploaded its source map, and the Xcode Sentry phase uploads only with a token and with auto-upload on.
// Reads names only; the token value is never printed.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function checkReleaseSourcemaps({ env, xcodeEnvLocal = "" }) {
  // Xcode sources .xcode.env.local over the inherited shell, so the file wins.
  const merged = { ...env, ...parseExports(xcodeEnvLocal) };
  const problems = [];
  if (!merged.SENTRY_AUTH_TOKEN) problems.push("SENTRY_AUTH_TOKEN is not set (shell or ios/.xcode.env.local)");
  if (merged.SENTRY_DISABLE_AUTO_UPLOAD === "true") problems.push("SENTRY_DISABLE_AUTO_UPLOAD=true skips the source-map upload");
  if (merged.SENTRY_ALLOW_FAILURE === "true") problems.push("SENTRY_ALLOW_FAILURE=true lets a failed upload pass silently");
  return { valid: problems.length === 0, problems };
}

function parseExports(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const match = /^\s*(?:export\s+)?([A-Z_]+)=["']?([^"'\s#;]*)["']?\s*(?:#.*)?$/.exec(line);
    if (match) out[match[1]] = match[2];
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL("../ios/.xcode.env.local", import.meta.url);
  const result = checkReleaseSourcemaps({ env: process.env, xcodeEnvLocal: existsSync(file) ? readFileSync(file, "utf8") : "" });
  if (!result.valid) {
    console.error("Release build would ship without a readable crash map:\n- " + result.problems.join("\n- "));
    process.exit(1);
  }
  console.log("Source-map upload is enabled for this Release build.");
}
