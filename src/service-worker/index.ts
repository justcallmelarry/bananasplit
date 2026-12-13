import { self } from '$app/service-worker';
import { version } from '$app/env';
import { immutable, assets, prerendered } from '$app/manifest';
import {
	buildShell,
	cacheName,
	classify,
	deleteOldShells,
	deleteRuntimeCaches,
	installShell,
	parsePush,
	respond,
	showTarget
} from '#lib/pwa/sw-core.js';

// The manifest paths are relative to the base path, and the app is served from the site root.
const absolute = ({ path }: { path: string }) => (path.startsWith('/') ? path : `/${path}`);

const shell = buildShell({
	immutable: immutable.map(absolute),
	assets: assets.map(absolute),
	pages: prerendered.map(absolute)
});

// A new worker installs in the background and waits; it only takes over when the page asks
// (SKIP_WAITING) or when no tab uses the old one any more. No `skipWaiting()` or `clients.claim()`,
// so a tab never changes build underneath the user.
self.addEventListener('install', (event) => {
	event.waitUntil(installShell(caches, fetch, version, shell));
});

self.addEventListener('activate', (event) => {
	event.waitUntil(deleteOldShells(caches, version));
});

self.addEventListener('fetch', (event) => {
	const route = classify(event.request, shell, self.location.origin);
	if (route.kind === 'pass') return;
	event.respondWith(
		caches.open(cacheName(version)).then((cache) => respond(route, event.request, cache, fetch))
	);
});

self.addEventListener('message', (event) => {
	switch (event.data?.type) {
		case 'SKIP_WAITING':
			void self.skipWaiting();
			break;
		case 'CLEAR_RUNTIME_CACHES':
			event.waitUntil(deleteRuntimeCaches(caches));
			break;
	}
});

// Only ever sent when the server has push set up (hooks/push.pb.js); the browser requires every
// push to end in a visible notification.
self.addEventListener('push', (event) => {
	const notification = parsePush(event.data?.text());
	if (!notification) return;
	event.waitUntil(self.registration.showNotification(notification.title, notification.options));
});

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	event.waitUntil(showTarget(self.clients, event.notification.data?.url));
});
