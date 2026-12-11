import { defineConfig } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8190';
const mailPort = process.env.E2E_MAIL_API_PORT ?? '2526';

// The suite drives the production image (compose.e2e.yaml) against a throwaway database. Tests
// create their own users and groups with unique names, so they run in parallel on one server.
export default defineConfig({
	testDir: 'e2e',
	testMatch: '**/*.spec.ts',
	globalSetup: './e2e/global-setup.ts',
	fullyParallel: true,
	workers: process.env.CI ? 2 : 4,
	retries: 0,
	forbidOnly: !!process.env.CI,
	reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
	timeout: 60_000,
	expect: { timeout: 10_000 },
	use: {
		baseURL,
		trace: 'retain-on-failure',
		launchOptions: { executablePath: process.env.CHROME_PATH || undefined }
	},
	webServer: {
		command: 'node e2e/mail-sink.ts',
		url: `http://127.0.0.1:${mailPort}/health`,
		reuseExistingServer: true
	}
});
