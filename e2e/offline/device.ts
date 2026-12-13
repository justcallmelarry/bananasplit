import { chromium, expect, type BrowserContext, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestUser } from '../api.js';
import { baseURL } from '../env.js';

const statusButton = (page: Page) => page.getByTestId('connectivity-status');

/**
 * One browser profile on disk, standing in for somebody's phone. The profile (service worker,
 * IndexedDB, localStorage) survives `restart()`, which closes the browser the way swiping the app
 * away does. Several devices in one test are several people, or one person on two phones.
 */
export type OpenOptions = {
	/** Runs on the origin after the session is stored and before the app first opens its database. */
	beforeFirstLoad?: (page: Page) => Promise<void>;
	/** The first page the app opens (a deep link on a device that has never synced); default `/groups`. */
	path?: string;
};

export class Device {
	private offline = false;
	private constructor(
		private readonly dir: string,
		private readonly user: TestUser,
		public context: BrowserContext,
		public page: Page
	) {}

	static async open(user: TestUser, options: OpenOptions = {}) {
		const dir = mkdtempSync(join(tmpdir(), 'bananasplit-device-'));
		const { context, page } = await Device.launch(dir);
		const device = new Device(dir, user, context, page);
		await device.signIn(options.beforeFirstLoad, options.path);
		return device;
	}

	private static async launch(dir: string) {
		const context = await chromium.launchPersistentContext(dir, {
			baseURL,
			executablePath: process.env.CHROME_PATH || undefined,
			channel: process.env.CHROME_PATH ? undefined : 'chromium',
			serviceWorkers: 'allow'
		});
		const page = context.pages()[0] ?? (await context.newPage());
		return { context, page };
	}

	private async signIn(beforeFirstLoad?: (page: Page) => Promise<void>, path = '/groups') {
		await this.page.goto('/offline.html');
		await this.page.evaluate(
			([token, record]) =>
				localStorage.setItem('pocketbase_auth', JSON.stringify({ token, record })),
			[this.user.token, this.user.record] as const
		);
		await beforeFirstLoad?.(this.page);
		await this.page.goto(path);
		await expect(statusButton(this.page)).toBeVisible();
	}

	/** Waits until the service worker has installed the shell and controls this page. */
	async installed() {
		await expect
			.poll(() =>
				this.page.evaluate(async () => {
					const registration = await navigator.serviceWorker.getRegistration();
					return registration?.active?.state ?? null;
				})
			)
			.toBe('activated');
		await this.page.reload();
		await expect
			.poll(() => this.page.evaluate(() => navigator.serviceWorker.controller !== null))
			.toBe(true);
	}

	async goOffline() {
		this.offline = true;
		await this.context.setOffline(true);
		await expect(statusButton(this.page)).toHaveAttribute('data-mode', 'offline');
	}

	async goOnline() {
		this.offline = false;
		await this.context.setOffline(false);
		await expect(statusButton(this.page)).not.toHaveAttribute('data-mode', 'offline');
	}

	/**
	 * Closes the browser and opens the same profile again, still offline if it was, on `path`.
	 * Offline, the page comes from the service worker and the mirror alone.
	 */
	async restart(path = '/') {
		await this.context.close();
		const { context, page } = await Device.launch(this.dir);
		this.context = context;
		this.page = page;
		if (this.offline) await this.context.setOffline(true);
		await this.page.goto(path);
		if (this.offline && !path.endsWith('.html')) {
			await expect(statusButton(this.page)).toHaveAttribute('data-mode', 'offline');
		}
	}

	/**
	 * What a browser does when it evicts site data: the databases are gone and nothing else is.
	 * Done from a page that does not run the app, so nothing rewrites them while they go.
	 */
	async evictStorage() {
		await this.restart('/offline.html');
		await this.page.evaluate(async () => {
			for (const { name } of await indexedDB.databases()) {
				await new Promise<void>((resolve, reject) => {
					const request = indexedDB.deleteDatabase(name!);
					request.onsuccess = () => resolve();
					request.onerror = () => reject(request.error);
				});
			}
		});
	}

	/**
	 * Backdates the stored token's `exp`, as if its lifetime had run out while the phone was away.
	 * The signature no longer matches, which is also what the server will say about it.
	 */
	async expireSession() {
		await this.page.evaluate(() => {
			const stored = JSON.parse(localStorage.getItem('pocketbase_auth')!);
			const [header, payload, signature] = stored.token.split('.');
			const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
			claims.exp = Math.floor(Date.now() / 1000) - 3600;
			const encoded = btoa(JSON.stringify(claims))
				.replace(/\+/g, '-')
				.replace(/\//g, '_')
				.replace(/=+$/, '');
			stored.token = [header, encoded, signature].join('.');
			localStorage.setItem('pocketbase_auth', JSON.stringify(stored));
		});
	}

	/** The IndexedDB databases of the app, as plain JSON, for the failure report. */
	async dumpIndexedDb() {
		return this.page.evaluate(async () => {
			const result: Record<string, Record<string, unknown[]>> = {};
			const names = (await indexedDB.databases()).map((db) => db.name!).filter(Boolean);
			for (const name of names) {
				const db = await new Promise<IDBDatabase>((resolve, reject) => {
					const request = indexedDB.open(name);
					request.onsuccess = () => resolve(request.result);
					request.onerror = () => reject(request.error);
				});
				result[name] = {};
				for (const store of Array.from(db.objectStoreNames)) {
					result[name][store] = await new Promise<unknown[]>((resolve, reject) => {
						const request = db.transaction(store).objectStore(store).getAll();
						request.onsuccess = () => resolve(request.result);
						request.onerror = () => reject(request.error);
					});
				}
				db.close();
			}
			return result;
		});
	}

	async close() {
		await this.context.close().catch(() => undefined);
		rmSync(this.dir, { recursive: true, force: true });
	}
}

export { statusButton };
