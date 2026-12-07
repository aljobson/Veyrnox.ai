#!/usr/bin/env node
import { spawn } from 'node:child_process';

const baseEnv = {
  ...process.env,
  EXPO_PUBLIC_DEV_API_BASE: 'http://localhost:8799',
  EXPO_PUBLIC_EDITOR_ENABLED: 'true',
  EXPO_PUBLIC_FULL_EDITOR_ENABLED: 'true',
  EXPO_PUBLIC_HARD_PAYWALL_ENABLED: 'false',
};

const mock = spawn(process.execPath, ['dev/mock-server.mjs'], {
  env: baseEnv,
  stdio: 'inherit',
});
const metro = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'start', '--', '--clear', '--port', '8081'], {
  env: baseEnv,
  stdio: 'inherit',
});

// Build the iOS bundle as soon as Metro answers. The runner opens the app when /status answers, and an app that finds
// no bundle ready in time on a loaded host falls back to its built-in bundle, which has no mock backend.
async function warmBundle() {
  const url = 'http://localhost:8081/index.bundle?platform=ios&dev=true&hot=false&lazy=true&transform.engine=hermes&transform.routerRoot=src%2Fapp';
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const response = await fetch(url);
      await response.arrayBuffer();
      if (response.ok) return;
    } catch {
      // Metro is not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}
void warmBundle();

let stopping = false;
function stop(signal = 'SIGTERM') {
  if (stopping) return;
  stopping = true;
  mock.kill(signal);
  metro.kill(signal);
}

process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
mock.on('exit', (code) => {
  if (!stopping) {
    stop();
    process.exitCode = code ?? 1;
  }
});
metro.on('exit', (code) => {
  if (!stopping) {
    stop();
    process.exitCode = code ?? 1;
  }
});
