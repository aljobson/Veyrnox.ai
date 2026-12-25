// Browser smoke tests for the three journeys: sign up, generate, buy
// (docs/product/ISSUES.md I5). Staging only — see e2e/README.md.
import { defineConfig, devices } from '@playwright/test';
import { BASE_URL } from './env.mjs';

export default defineConfig({
    testDir: '.',
    // Only the smoke's own specs. Every other spec here has its own config
    // (page-coverage, music-preview, music-server, authenticated-fixtures), and
    // a '*.spec.mjs' glob pulled them all into the 15-minute staging smoke.
    testMatch: ['music-beat-cloud.spec.mjs', 'music-beat-cloud-a11y.spec.mjs'],
    testIgnore: 'authenticated-*.spec.mjs',
    timeout: 60_000,
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : 'list',
    use: {
        baseURL: BASE_URL, actionTimeout: 20_000,
        // generate.spec.mjs and buy.spec.mjs sign in with a real staging session
        // (__Host-veyrnox_refresh cookie + access token), so traces and screenshots
        // must never be retained — e2e.yml uploads test-results/ on a public repo.
        trace: 'off',
        screenshot: 'off',
    },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
