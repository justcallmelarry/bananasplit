import { describe, expect, it } from 'vitest';
import {
	buildShell,
	cacheName,
	classify,
	deleteOldShells,
	deleteRuntimeCaches,
	installShell,
	OFFLINE_URL,
	parsePush,
	respond,
	showTarget,
	SHELL_URL,
	type CacheLike,
	type CacheStorageLike,
	type ClientsLike,
	type WindowClientLike
} from './sw-core.js';

const ORIGIN = 'https://split.example';

function fakeCaches(): CacheStorageLike & { stores: Map<string, Map<string, Response>> } {
	const stores = new Map<string, Map<string, Response>>();
	const cacheOf = (name: string): CacheLike => {
		const store = stores.get(name)!;
		return {
			match: async (key) => store.get(key)?.clone(),
			put: async (key, response) => void store.set(key, response)
		};
	};
	return {
		stores,
		open: async (name) => {
			if (!stores.has(name)) stores.set(name, new Map());
			return cacheOf(name);
		},
		keys: async () => [...stores.keys()],
		delete: async (name) => stores.delete(name)
	};
}

const asset = (body: string, type: string) => () =>
	new Response(body, { headers: { 'content-type': type } });
const html = (body = '<html></html>') => asset(body, 'text/html; charset=utf-8');
const js = (body = 'export {}') => asset(body, 'text/javascript');

const shell = buildShell({
	immutable: ['/_app/immutable/entry/app.1.js', '/_app/immutable/assets/0.1.css'],
	assets: [
		'/icon-192.png',
		'/manifest.webmanifest',
		'/offline.html',
		'/robots.txt',
		'/og-image.png'
	],
	pages: ['/landing']
});

const request = (path: string, { method = 'GET', mode = 'navigate' } = {}) => ({
	method,
	mode,
	url: `${ORIGIN}${path}`
});
const route = (path: string, init?: { method?: string; mode?: string }) =>
	classify(request(path, init), shell, ORIGIN);

describe('buildShell', () => {
	it('precaches the shell, pages, hashed files and static files, once each', () => {
		expect(shell.urls).toEqual([
			SHELL_URL,
			'/landing',
			'/_app/immutable/entry/app.1.js',
			'/_app/immutable/assets/0.1.css',
			'/icon-192.png',
			'/manifest.webmanifest',
			'/offline.html'
		]);
		expect(buildShell({ immutable: ['/a.js', '/a.js'], assets: [], pages: ['/'] }).urls).toEqual([
			'/',
			'/a.js'
		]);
	});

	it('leaves out static files that are not part of the app', () => {
		expect(shell.precached.has('/robots.txt')).toBe(false);
		expect(shell.precached.has('/og-image.png')).toBe(false);
	});
});

describe('classify', () => {
	it('serves the shell for every extension-less navigation, deep links included', () => {
		for (const path of ['/', '/groups', '/groups/abc123/balances', '/invite/xyz', '/sign-in']) {
			expect(route(path)).toEqual({ kind: 'shell' });
		}
	});

	it('serves a prerendered page from its own copy', () => {
		expect(route('/landing')).toEqual({ kind: 'page', path: '/landing' });
	});

	it('answers precached files from the cache, for subresources and navigations alike', () => {
		const path = '/_app/immutable/entry/app.1.js';
		expect(route(path, { mode: 'cors' })).toEqual({ kind: 'asset', path });
		expect(route('/icon-192.png', { mode: 'no-cors' })).toEqual({
			kind: 'asset',
			path: '/icon-192.png'
		});
		expect(route('/icon-192.png')).toEqual({ kind: 'asset', path: '/icon-192.png' });
	});

	it('sends an unknown file navigation to the network, then offline.html', () => {
		expect(route('/missing.png')).toEqual({ kind: 'unknown-static' });
	});

	it('never touches the API, the admin UI, version.json or the worker itself', () => {
		for (const path of [
			'/api/collections/users/records',
			'/api/bananasplit/config',
			'/api',
			'/_/',
			'/_/#/settings',
			'/_app/version.json',
			'/service-worker.js'
		]) {
			expect(route(path)).toEqual({ kind: 'pass' });
			expect(route(path, { mode: 'cors' })).toEqual({ kind: 'pass' });
		}
	});

	it('still treats /_app/immutable files as the app, not as /_ admin', () => {
		expect(route('/_app/immutable/entry/app.1.js', { mode: 'cors' }).kind).toBe('asset');
	});

	it('ignores writes, other origins and uncached subresources', () => {
		expect(route('/groups', { method: 'POST' })).toEqual({ kind: 'pass' });
		expect(
			classify({ method: 'GET', mode: 'cors', url: 'https://cdn.example/x.js' }, shell, ORIGIN)
		).toEqual({
			kind: 'pass'
		});
		expect(route('/some/other.json', { mode: 'cors' })).toEqual({ kind: 'pass' });
	});

	it('leaves ?nosw alone so the debugging escape hatch always reaches the network', () => {
		expect(route('/?nosw')).toEqual({ kind: 'pass' });
	});
});

describe('installShell', () => {
	const files: Record<string, () => Response> = {
		'/': html(),
		'/landing': html('<html>landing</html>'),
		'/_app/immutable/entry/app.1.js': js(),
		'/_app/immutable/assets/0.1.css': asset('a{}', 'text/css'),
		'/icon-192.png': asset('png', 'image/png'),
		'/manifest.webmanifest': asset('{}', 'application/manifest+json'),
		'/offline.html': html('<html>offline</html>')
	};
	const serve =
		(overrides: Record<string, () => Response> = {}, calls: string[] = []): typeof fetch =>
		async (input) => {
			const path = String(input);
			calls.push(path);
			const make = { ...files, ...overrides }[path];
			if (!make) throw new TypeError('Failed to fetch');
			return make();
		};

	it('stores every shell file under the version-named cache', async () => {
		const caches = fakeCaches();
		await installShell(caches, serve(), 'v1', shell);

		const store = caches.stores.get(cacheName('v1'))!;
		expect([...store.keys()].sort()).toEqual([...shell.urls].sort());
		expect(await store.get('/landing')!.text()).toBe('<html>landing</html>');
	});

	it('bypasses the HTTP cache', async () => {
		const seen: unknown[] = [];
		const fetchFn: typeof fetch = async (input, init) => {
			seen.push(init?.cache);
			return files[String(input)]();
		};
		await installShell(fakeCaches(), fetchFn, 'v1', shell);

		expect(new Set(seen)).toEqual(new Set(['reload']));
	});

	it('is all or nothing when a file cannot be fetched', async () => {
		const caches = fakeCaches();
		await caches.open(cacheName('v0'));

		await expect(
			installShell(
				caches,
				serve({ '/_app/immutable/entry/app.1.js': () => new Response('', { status: 404 }) }),
				'v1',
				shell
			)
		).rejects.toThrow('/_app/immutable/entry/app.1.js failed: 404');

		expect([...caches.stores.keys()]).toEqual([cacheName('v0')]);
	});

	it('fails when the network drops during install, leaving no partial cache', async () => {
		const caches = fakeCaches();
		const down = serve({
			'/icon-192.png': () => {
				throw new TypeError('Failed to fetch');
			}
		});

		await expect(installShell(caches, down, 'v1', shell)).rejects.toThrow('Failed to fetch');
		expect(caches.stores.size).toBe(0);
	});

	it('refuses the SPA fallback served in place of a missing script', async () => {
		const caches = fakeCaches();

		await expect(
			installShell(caches, serve({ '/_app/immutable/entry/app.1.js': html() }), 'v1', shell)
		).rejects.toThrow('got HTML for a non-page file');
		expect(caches.stores.size).toBe(0);
	});

	it('refuses a redirected response, which cannot answer a navigation', async () => {
		const redirected = () => {
			const response = html()();
			Object.defineProperty(response, 'redirected', { value: true });
			return response;
		};

		await expect(
			installShell(fakeCaches(), serve({ '/': redirected }), 'v1', shell)
		).rejects.toThrow('redirected');
	});

	it('deletes the new cache when writing to it fails', async () => {
		const caches = fakeCaches();
		const open = caches.open;
		caches.open = async (name) => ({
			...(await open(name)),
			put: async () => {
				throw new DOMException('full', 'QuotaExceededError');
			}
		});

		await expect(installShell(caches, serve(), 'v1', shell)).rejects.toThrow('full');
		expect(caches.stores.size).toBe(0);
	});
});

describe('cache cleanup', () => {
	it('deletes earlier shells on activate and keeps the current one and foreign caches', async () => {
		const caches = fakeCaches();
		for (const name of [cacheName('v1'), cacheName('v2'), cacheName('v3'), 'other']) {
			await caches.open(name);
		}

		await deleteOldShells(caches, 'v3');

		expect([...caches.stores.keys()]).toEqual([cacheName('v3'), 'other']);
	});

	it('removes runtime caches on sign-out without touching any shell', async () => {
		const caches = fakeCaches();
		for (const name of [cacheName('v1'), cacheName('v2'), 'runtime-avatars']) {
			await caches.open(name);
		}

		await deleteRuntimeCaches(caches);

		expect([...caches.stores.keys()]).toEqual([cacheName('v1'), cacheName('v2')]);
	});
});

describe('respond', () => {
	const cacheWith = async (entries: Record<string, string>) => {
		const caches = fakeCaches();
		const cache = await caches.open('c');
		for (const [key, body] of Object.entries(entries)) await cache.put(key, new Response(body));
		return cache;
	};
	const never: typeof fetch = async () => {
		throw new TypeError('Failed to fetch');
	};
	const req = (path: string) => new Request(`${ORIGIN}${path}`);
	const text = async (response: Promise<Response>) => (await response).text();

	it('loads a deep link from the cached shell with no network', async () => {
		const cache = await cacheWith({ '/': 'shell', '/offline.html': 'offline' });

		expect(await text(respond({ kind: 'shell' }, req('/groups/a/balances'), cache, never))).toBe(
			'shell'
		);
	});

	it('serves a prerendered page and a precached file from the cache', async () => {
		const cache = await cacheWith({ '/': 'shell', '/landing': 'landing', '/icon-192.png': 'png' });

		expect(
			await text(respond({ kind: 'page', path: '/landing' }, req('/landing'), cache, never))
		).toBe('landing');
		expect(
			await text(
				respond({ kind: 'asset', path: '/icon-192.png' }, req('/icon-192.png'), cache, never)
			)
		).toBe('png');
	});

	it('falls back to the network when the cache lost the file', async () => {
		const cache = await cacheWith({});
		const online: typeof fetch = async () => new Response('from network');

		expect(await text(respond({ kind: 'shell' }, req('/groups'), cache, online))).toBe(
			'from network'
		);
	});

	it('shows offline.html when the cache and the network are both gone', async () => {
		const cache = await cacheWith({ [OFFLINE_URL]: 'offline' });

		expect(await text(respond({ kind: 'shell' }, req('/groups'), cache, never))).toBe('offline');
		expect(await text(respond({ kind: 'unknown-static' }, req('/x.png'), cache, never))).toBe(
			'offline'
		);
	});

	it('lets a missing asset fail instead of answering with the offline page', async () => {
		const cache = await cacheWith({ [OFFLINE_URL]: 'offline' });

		await expect(
			respond(
				{ kind: 'asset', path: '/_app/immutable/x.js' },
				req('/_app/immutable/x.js'),
				cache,
				never
			)
		).rejects.toThrow('Failed to fetch');
	});
});

describe('parsePush', () => {
	const message = {
		title: 'Trip to Rome',
		body: 'Alice added Pizza, €24.00 (you owe €12.00)',
		url: '/groups/g1/expenses/e1/edit',
		tag: 'a1',
		lang: 'fi'
	};

	it('turns the server message into a notification that opens its url', () => {
		expect(parsePush(JSON.stringify(message))).toEqual({
			title: 'Trip to Rome',
			options: {
				body: 'Alice added Pizza, €24.00 (you owe €12.00)',
				tag: 'a1',
				lang: 'fi',
				icon: '/icon-192.png',
				badge: '/icon-192.png',
				data: { url: '/groups/g1/expenses/e1/edit' }
			}
		});
	});

	it.each([null, undefined, '', 'plain text', '[]', '"x"', '{}', '{"title":"x"}', '{"body":"x"}'])(
		'returns nothing for %j',
		(text) => {
			expect(parsePush(text)).toBeNull();
		}
	);

	it.each([
		'https://evil.example/x',
		'//evil.example/x',
		'/\\evil.example',
		'javascript:alert(1)',
		5,
		undefined
	])('never points outside the app: %j', (url) => {
		expect(parsePush(JSON.stringify({ ...message, url }))?.options.data.url).toBe('/groups');
	});

	it('leaves out a tag or language that is not text', () => {
		const { options } = parsePush(JSON.stringify({ ...message, tag: 3, lang: null }))!;
		expect(options).not.toHaveProperty('tag');
		expect(options).not.toHaveProperty('lang');
	});
});

describe('showTarget', () => {
	function windowClient(overrides: Partial<WindowClientLike> = {}) {
		const calls: string[] = [];
		const client: WindowClientLike = {
			focus: async () => {
				calls.push('focus');
				return client;
			},
			navigate: async (url) => {
				calls.push(`navigate ${url}`);
			},
			...overrides
		};
		return { client, calls };
	}

	function clientsOf(windows: WindowClientLike[]) {
		const opened: string[] = [];
		const clients: ClientsLike = {
			matchAll: async () => windows,
			openWindow: async (url) => void opened.push(url)
		};
		return { clients, opened };
	}

	it('focuses an open window and takes it to the url', async () => {
		const { client, calls } = windowClient();
		const { clients, opened } = clientsOf([client]);
		await showTarget(clients, '/groups/g1/expenses');
		expect(calls).toEqual(['focus', 'navigate /groups/g1/expenses']);
		expect(opened).toEqual([]);
	});

	it('opens a window when none is open', async () => {
		const { clients, opened } = clientsOf([]);
		await showTarget(clients, '/groups/g1/expenses');
		expect(opened).toEqual(['/groups/g1/expenses']);
	});

	it('opens a window when the open one cannot be navigated', async () => {
		const { client } = windowClient({
			navigate: async () => {
				throw new Error('not controlled');
			}
		});
		const { clients, opened } = clientsOf([client]);
		await showTarget(clients, '/groups/g1/expenses');
		expect(opened).toEqual(['/groups/g1/expenses']);
	});

	it('does not leave the app, whatever the notification carries', async () => {
		const { clients, opened } = clientsOf([]);
		await showTarget(clients, 'https://evil.example/');
		expect(opened).toEqual(['/groups']);
	});
});
