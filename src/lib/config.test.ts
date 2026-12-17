import { describe, expect, it } from 'vitest';
import { CONFIG_STORAGE_KEY, ConfigStore, DEFAULT_CONFIG } from './config.svelte.js';

class MemoryStorage {
	data = new Map<string, string>();
	getItem(key: string) {
		return this.data.get(key) ?? null;
	}
	setItem(key: string, value: string) {
		this.data.set(key, value);
	}
}

const SERVER = {
	enableExpenseDocuments: true,
	enableReceiptExtract: false,
	enableCategoryExtract: true,
	enableGroupDeletion: true,
	groupDeletionGraceDays: 14,
	expenseDeletionGraceDays: 7,
	enableInviteEmail: true,
	pushPublicKey: 'BKey',
	setupPending: true,
	requireEmailVerification: false,
	defaultCurrencyCode: 'EUR'
};

const online = (body: unknown = SERVER) =>
	(async () => new Response(JSON.stringify(body), { status: 200 })) as typeof fetch;
const offline = (async () => {
	throw new TypeError('Failed to fetch');
}) as typeof fetch;

describe('ConfigStore', () => {
	it('uses safe defaults when nothing is cached and the server is unreachable', async () => {
		const store = new ConfigStore(offline, new MemoryStorage());
		await store.load();
		expect(store.current).toEqual(DEFAULT_CONFIG);
		expect(store.current.enableReceiptExtract).toBe(false);
		// Until the server says otherwise, verification is assumed to be required.
		expect(store.current.requireEmailVerification).toBe(true);
		expect(store.source).toBe('default');
	});

	it('keeps the flags from the last online load when starting offline', async () => {
		const storage = new MemoryStorage();
		const first = new ConfigStore(online(), storage);
		await first.load();
		expect(first.current).toEqual(SERVER);
		expect(first.source).toBe('server');

		const second = new ConfigStore(offline, storage);
		expect(second.current).toEqual(SERVER);
		await second.load();
		expect(second.current).toEqual(SERVER);
		expect(second.source).toBe('cache');
	});

	it('falls back to 30 days for an unusable grace period', async () => {
		for (const value of [0, -1, 1.5, '7', 5000, null]) {
			const store = new ConfigStore(
				online({ ...SERVER, groupDeletionGraceDays: value }),
				new MemoryStorage()
			);
			await store.load();
			expect(store.current.groupDeletionGraceDays, String(value)).toBe(30);
		}
	});

	it('keeps the cached config on a server error', async () => {
		const storage = new MemoryStorage();
		await new ConfigStore(online(), storage).load();
		const failing = (async () => new Response('oops', { status: 502 })) as typeof fetch;
		const store = new ConfigStore(failing, storage);
		await store.load();
		expect(store.current).toEqual(SERVER);
	});

	it('replaces invalid fields with defaults and ignores a corrupt cache', async () => {
		const store = new ConfigStore(
			online({ ...SERVER, enableGroupDeletion: 'yes', defaultCurrencyCode: 'euro', extra: 1 }),
			new MemoryStorage()
		);
		await store.load();
		expect(store.current.enableGroupDeletion).toBe(false);
		expect(store.current.defaultCurrencyCode).toBe('USD');
		expect(store.current.groupDeletionGraceDays).toBe(14);
		expect(store.current).not.toHaveProperty('extra');

		const corrupt = new MemoryStorage();
		corrupt.setItem(CONFIG_STORAGE_KEY, '{not json');
		expect(new ConfigStore(offline, corrupt).current).toEqual(DEFAULT_CONFIG);
	});
});
