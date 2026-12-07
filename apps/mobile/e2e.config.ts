import { mobile } from '@e2e-dev/mobile';
import type { E2EConfig } from 'e2e';

const e2eDevice = process.env.E2E_DEVICE ?? 'iPhone 17 Pro';

const iphone = mobile({
  platform: 'ios',
  device: e2eDevice,
});

export default {
  tests: 'tests/**/*.e2e.ts',
  targets: [
    {
      name: 'ios-simulator',
      engine: iphone,
      app: {
        bundleId: 'ai.veyrnox.app',
        launchArguments: [
          '--initialUrl',
          'http://localhost:8081',
          '-EXDevMenuShowsAtLaunch',
          'NO',
          '-EXDevMenuIsOnboardingFinished',
          'YES',
          '-EXDevMenuShowFloatingActionButton',
          'NO',
        ],
        command: {
          executable: 'node',
          args: ['dev/e2e-stack.mjs'],
          log: '.e2e/logs/stack.log',
          reuseExisting: true,
          startupTimeout: 120_000,
        },
        readyUrl: 'http://localhost:8081/status',
        environment: 'test',
      },
    },
  ],
  workers: 1,
  retries: 0,
  // Signing in through first run can take minutes when the Mac is loaded.
  timeout: 300_000,
  launchTimeout: 120_000,
  actionTimeout: 15_000,
  assertionTimeout: 15_000,
  trace: 'retain-on-failure',
  // Some simulator runtimes have no video capture service ("Video capture service not available"), and a failed
  // recording ends the session. E2E_VIDEO=off runs without it.
  video: process.env.E2E_VIDEO === 'off' ? 'off' : 'retain-on-failure',
} satisfies E2EConfig;
