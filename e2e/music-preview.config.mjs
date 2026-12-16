import { defineConfig } from '@playwright/test';

const externalBaseUrl = process.env.E2E_BASE_URL;
const defaultBaseUrl = 'http://127.0.0.1:4403';

export default defineConfig({
  testDir: '.',
  testMatch: 'music-preview.spec.mjs',
  timeout: 45_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  ...(externalBaseUrl ? {} : {
    webServer: {
      command: 'npm run dev -- --webpack --hostname 127.0.0.1 --port 4403',
      cwd: '..',
      url: `${defaultBaseUrl}/app/music/create`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...process.env,
        VEYRNOX_E2E_ISOLATED: 'true',
        MUSIC_UI_ENABLED: 'false',
        MUSIC_RUNTIME_FLAGS: '{}',
      },
    },
  }),
  use: {
    baseURL: externalBaseUrl || defaultBaseUrl,
    browserName: 'chromium',
    launchOptions: { executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
