/**
 * The service worker's logic, free of `$app/*` imports so it runs in unit tests with fake caches.
 * The worker (`src/service-worker/index.ts`) only wires it to the events.
 *
 * The app shell is cache-first and the data is never cached here: `/api/*` and `/_/*` are left to
 * the browser, whose own network failure (a `TypeError`, "status 0" in the PocketBase SDK) is what
 * the app treats as offline. The mirror (bananasplit#54) and the outbox (#58) own the data.
 */

export const CACHE_PREFIX = 'shell-';
/** The SPA fallback. `/index.html` redirects to `/` on PocketBase, and a redirected response may not answer a navigation. */
export const SHELL_URL = '/';
export const OFFLINE_URL = '/offline.html';

export const cacheName = (version: string) => `${CACHE_PREFIX}${version}`;

/** Static files that are not part of the app and would only waste the first visit's bandwidth. */
const NOT_PRECACHED = new Set(['/robots.txt', '/og-image.png', '/service-worker.js']);

export type ShellManifest = {
	/** Hashed build output, e.g. `/_app/immutable/chunks/x.js`. */
	immutable: readonly string[];
	/** Files from `static/`. */
	assets: readonly string[];
	/** Prerendered page pathnames, e.g. `/landing`. */
	pages: readonly string[];
};

export type Shell = {
	/** Everything that is fetched at install, keyed by pathname. */
	urls: readonly string[];
	pages: ReadonlySet<string>;
	precached: ReadonlySet<string>;
};

export function buildShell({ immutable, assets, pages }: ShellManifest): Shell {
	const files = [...immutable, ...assets].filter((path) => !NOT_PRECACHED.has(path));
	const urls = [...new Set([SHELL_URL, ...pages, ...files])];
	return { urls, pages: new Set(pages), precached: new Set(urls) };
}

export type Route =
	| { kind: 'pass' }
	| { kind: 'shell' }
	| { kind: 'page'; path: string }
	| { kind: 'asset'; path: string }
	| { kind: 'unknown-static' };

const hasExtension = (path: string) =>
	/\.[A-Za-z0-9]+$/.test(path.slice(path.lastIndexOf('/') + 1));
const isPrefix = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** Decides what the worker does with a request; `pass` means it does not answer at all. */
export function classify(
	request: { method: string; mode: string; url: string },
	shell: Shell,
	origin: string
): Route {
	if (request.method !== 'GET') return { kind: 'pass' };
	const url = new URL(request.url);
	if (url.origin !== origin) return { kind: 'pass' };
	const path = url.pathname;

	if (isPrefix(path, '/api') || isPrefix(path, '/_')) return { kind: 'pass' };
	if (path === '/_app/version.json' || path === '/service-worker.js') return { kind: 'pass' };
	if (url.searchParams.has('nosw')) return { kind: 'pass' };

	if (shell.pages.has(path)) return { kind: 'page', path };
	if (shell.precached.has(path) && path !== SHELL_URL) return { kind: 'asset', path };
	if (request.mode !== 'navigate') return { kind: 'pass' };
	return hasExtension(path) ? { kind: 'unknown-static' } : { kind: 'shell' };
}

export type CacheLike = {
	match(key: string): Promise<Response | undefined>;
	put(key: string, response: Response): Promise<void>;
};

export type CacheStorageLike = {
	open(name: string): Promise<CacheLike>;
	keys(): Promise<string[]>;
	delete(name: string): Promise<boolean>;
};

/**
 * Answers a classified request from the shell cache. Without a cached copy (the cache was
 * evicted) it falls back to the network, and for a page navigation to `offline.html` last.
 */
export async function respond(
	route: Exclude<Route, { kind: 'pass' }>,
	request: Request,
	cache: CacheLike,
	fetchFn: typeof fetch
): Promise<Response> {
	const key =
		route.kind === 'shell' ? SHELL_URL : route.kind === 'unknown-static' ? '' : route.path;
	const cached = key ? await cache.match(key) : undefined;
	if (cached) return cached;

	try {
		return await fetchFn(request);
	} catch (error) {
		if (route.kind === 'asset') throw error;
		const offline = await cache.match(OFFLINE_URL);
		if (offline) return offline;
		throw error;
	}
}

function failsValidation(path: string, shell: Shell, response: Response): string | null {
	if (!response.ok) return `${response.status}`;
	if (response.redirected) return 'redirected';
	const isHtml = (response.headers.get('content-type') ?? '').includes('text/html');
	const expectsHtml = shell.pages.has(path) || path === SHELL_URL || path.endsWith('.html');
	// PocketBase answers a missing file with the SPA fallback (200, HTML): caching it as a script
	// or stylesheet would break the app offline
	if (isHtml && !expectsHtml) return 'got HTML for a non-page file';
	return null;
}

/**
 * Downloads the whole shell into a new cache, all or nothing: if any file is missing or wrong the
 * cache is deleted and this throws, so the install fails and the previous worker keeps its shell.
 */
export async function installShell(
	caches: CacheStorageLike,
	fetchFn: typeof fetch,
	version: string,
	shell: Shell
): Promise<void> {
	const name = cacheName(version);
	const responses = await Promise.all(
		shell.urls.map(async (path) => {
			const response = await fetchFn(path, { cache: 'reload' });
			const problem = failsValidation(path, shell, response);
			if (problem) throw new Error(`Precache of ${path} failed: ${problem}`);
			return [path, response] as const;
		})
	);

	const cache = await caches.open(name);
	try {
		for (const [path, response] of responses) await cache.put(path, response);
	} catch (error) {
		await caches.delete(name);
		throw error;
	}
}

/** Deletes the shells of earlier versions; only runs once the new shell is complete. */
export async function deleteOldShells(caches: CacheStorageLike, version: string): Promise<void> {
	const current = cacheName(version);
	for (const key of await caches.keys()) {
		if (key.startsWith(CACHE_PREFIX) && key !== current) await caches.delete(key);
	}
}

/**
 * Sign-out: removes every cache that is not an app shell. Shells hold no user data and the next
 * version's shell may be waiting in its own cache, so they stay.
 */
export async function deleteRuntimeCaches(caches: CacheStorageLike): Promise<void> {
	for (const key of await caches.keys()) {
		if (!key.startsWith(CACHE_PREFIX)) await caches.delete(key);
	}
}

export type PushNotification = {
	title: string;
	options: {
		body: string;
		tag?: string;
		lang?: string;
		icon: string;
		badge: string;
		data: { url: string };
	};
};

const NOTIFICATION_ICON = '/icon-192.png';

/** A same-origin path, or the groups list: a notification never sends the user elsewhere. */
function localPath(url: unknown): string {
	return typeof url === 'string' && /^\/(?![/\\])/.test(url) ? url : '/groups';
}

/**
 * The notification for a push message. The server writes the text in the recipient's language
 * (hooks/lib/push.js), so the worker only reads it. Null for anything that is not that message.
 */
export function parsePush(text: string | null | undefined): PushNotification | null {
	if (!text) return null;
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return null;
	}
	if (!data || typeof data !== 'object') return null;
	const { title, body, tag, lang, url } = data as Record<string, unknown>;
	if (typeof title !== 'string' || typeof body !== 'string') return null;
	return {
		title,
		options: {
			body,
			...(typeof tag === 'string' ? { tag } : {}),
			...(typeof lang === 'string' ? { lang } : {}),
			icon: NOTIFICATION_ICON,
			badge: NOTIFICATION_ICON,
			data: { url: localPath(url) }
		}
	};
}

export type WindowClientLike = {
	focus(): Promise<WindowClientLike>;
	navigate?(url: string): Promise<unknown>;
};

export type ClientsLike = {
	matchAll(options: {
		type: 'window';
		includeUncontrolled: true;
	}): Promise<readonly WindowClientLike[]>;
	openWindow(url: string): Promise<unknown>;
};

/** Brings an open window of the app to `url`, or opens one. */
export async function showTarget(clients: ClientsLike, url: unknown): Promise<void> {
	const path = localPath(url);
	const [open] = await clients.matchAll({ type: 'window', includeUncontrolled: true });
	if (open) {
		try {
			const focused = await open.focus();
			await focused.navigate?.(path);
			return;
		} catch {
			// a window that cannot be navigated (not controlled by this worker): open a new one
		}
	}
	await clients.openWindow(path);
}
