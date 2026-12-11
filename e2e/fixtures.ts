import { test as base, expect, type Browser, type Page } from '@playwright/test';
import { createUser, type TestUser } from './api.js';

type As = (user: TestUser, options?: { locale?: string }) => Promise<Page>;

/**
 * `as(user)` opens a page in a fresh browser context that is already signed in as `user`, by
 * storing the session the way the app does. Use one per person in a multi-user test; they are
 * closed when the test ends. The sign-in pages themselves are covered by auth.spec.ts.
 */
export const test = base.extend<{ as: As; user: TestUser }>({
	as: async ({ browser }: { browser: Browser }, use) => {
		const contexts: Awaited<ReturnType<Browser['newContext']>>[] = [];
		await use(async (user, options) => {
			const context = await browser.newContext({ locale: options?.locale });
			contexts.push(context);
			await context.addInitScript(
				([token, record]) =>
					localStorage.setItem('pocketbase_auth', JSON.stringify({ token, record })),
				[user.token, user.record] as const
			);
			return context.newPage();
		});
		await Promise.all(contexts.map((context) => context.close()));
	},
	user: async ({}, use) => use(await createUser())
});

export { expect };

/** The URL path of a page, without the query, for assertions that must not match `?next=`. */
export const pathOf = (page: Page) => new URL(page.url()).pathname;
