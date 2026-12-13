import { defineConfig } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8190';

// The suite drives the production image (compose.e2e.yaml) against a throwaway database, with the
// mail sink and the AI stub running next to it there. Tests create their own users and groups
// with unique names, so they run in parallel on one server.
export default defineConfig({
	testDir: 'e2e',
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
	projects: [
		{ name: 'app', testMatch: '*.spec.ts', testIgnore: ['offline/**', 'cron/**'] },
		{ name: 'offline', testMatch: 'offline/**/*.spec.ts', testIgnore: 'offline/update.spec.ts' },
		// The cron job acts on every due series on the server, so these run alone, after the rest.
		{
			name: 'cron',
			testMatch: 'cron/**/*.spec.ts',
			fullyParallel: false,
			dependencies: ['app', 'offline']
		},
		// Swaps the served build, so it runs alone, after everything else.
		{
			name: 'offline-update',
			testMatch: 'offline/update.spec.ts',
			dependencies: ['app', 'offline', 'cron']
		}
	]
});
