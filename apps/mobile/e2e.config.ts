import { mobile } from '@e2e-dev/mobile';
import type { E2EConfig } from 'e2e';

const iphone = mobile({
  platform: 'ios',
  device: 'iPhone 17 Pro',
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
          executable: 'npm',
          args: ['run', 'start', '--', '--port', '8081'],
          env: {
            EXPO_PUBLIC_EDITOR_ENABLED: 'true',
            EXPO_PUBLIC_FULL_EDITOR_ENABLED: 'true',
          },
          log: '.e2e/logs/metro.log',
          reuseExisting: true,
          startupTimeout: 120_000,
        },
        readyUrl: 'http://localhost:8081/status',
        environment: 'staging',
      },
    },
  ],
  workers: 1,
  timeout: 120_000,
  launchTimeout: 120_000,
  trace: 'retain-on-failure',
} satisfies E2EConfig;
