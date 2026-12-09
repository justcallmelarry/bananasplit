import * as z from 'zod';

const configSchema = z.object({
	enableExpenseDocuments: z.boolean().catch(false),
	enableReceiptExtract: z.boolean().catch(false),
	enableCategoryExtract: z.boolean().catch(false),
	enableGroupDeletion: z.boolean().catch(false),
	defaultCurrencyCode: z
		.string()
		.regex(/^[A-Z]{3}$/)
		.catch('USD'),
	analyticsProviders: z.array(z.enum(['console', 'plausible', 'umami'])).catch([]),
	analytics: z
		.object({
			plausible: z
				.object({
					domain: z.string(),
					host: z.string().nullable(),
					scriptUrl: z.string().nullable(),
					apiUrl: z.string().nullable()
				})
				.optional()
				.catch(undefined),
			umami: z
				.object({
					websiteId: z.string(),
					scriptUrl: z.string().nullable(),
					hostUrl: z.string().nullable()
				})
				.optional()
				.catch(undefined)
		})
		.catch({})
});

export type RuntimeConfig = z.output<typeof configSchema>;

export const DEFAULT_CONFIG: RuntimeConfig = configSchema.parse({});

export const CONFIG_STORAGE_KEY = 'bananasplit:config';
export const CONFIG_URL = '/api/bananasplit/config';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/**
 * Deployment config from `GET /api/bananasplit/config`. Starts from the last successful response
 * (so flags are known offline), then refreshes from the server; safe defaults only when nothing
 * was ever cached.
 */
export class ConfigStore {
	current = $state<RuntimeConfig>(DEFAULT_CONFIG);
	source = $state<'default' | 'cache' | 'server'>('default');

	constructor(
		private readonly fetchFn: typeof fetch,
		private readonly storage: Storage | null
	) {
		const cached = this.readCache();
		if (cached) {
			this.current = cached;
			this.source = 'cache';
		}
	}

	private readCache(): RuntimeConfig | null {
		try {
			const raw = this.storage?.getItem(CONFIG_STORAGE_KEY);
			return raw ? configSchema.parse(JSON.parse(raw)) : null;
		} catch {
			return null;
		}
	}

	/** Refreshes from the server; failures keep the current (cached or default) config. */
	async load(): Promise<void> {
		try {
			const res = await this.fetchFn(CONFIG_URL);
			if (!res.ok) return;
			const config = configSchema.parse(await res.json());
			this.current = config;
			this.source = 'server';
			this.storage?.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
		} catch {
			// Offline or a broken response: keep what we have.
		}
	}
}

function browserStorage(): Storage | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

export const config = new ConfigStore((...args) => fetch(...args), browserStorage());
