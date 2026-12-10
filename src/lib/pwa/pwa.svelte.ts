import { pb } from '../pocketbase.js';
import {
	detectInstallEnvironment,
	mayReloadForUpdate,
	wantsNoServiceWorker
} from './environment.js';

/** Chromium's install prompt event; not in the DOM typings. */
type BeforeInstallPromptEvent = Event & {
	prompt(): Promise<void>;
	userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const WORKER_URL = '/service-worker.js';
const UPDATE_CHECK_MS = 60 * 60 * 1000;
const FOCUS_CHECK_MIN_GAP_MS = 60 * 1000;
const LAST_RELOAD_KEY = 'bananasplit:sw-reload';

/**
 * The service worker lifecycle and install prompts. The worker (`src/service-worker/`) precaches
 * the app shell; this class registers it, tells the user when a new build waits, and keeps the
 * install entry points (Chromium prompt, iOS hint) for the user menu.
 */
class Pwa {
	/** A new build is installed and waiting; reloading switches to it. */
	updateReady = $state(false);
	installEvent = $state<BeforeInstallPromptEvent | null>(null);
	ios = $state(false);
	standalone = $state(false);
	iosHintOpen = $state(false);

	private registration: ServiceWorkerRegistration | null = null;
	private reloadRequested = false;
	private lastUpdateCheck = 0;
	private started = false;

	get canInstall() {
		return this.installEvent !== null && !this.standalone;
	}

	get showIosHint() {
		return this.ios && !this.standalone;
	}

	/** Browser only. Safe to call more than once. */
	start() {
		if (this.started || typeof window === 'undefined') return;
		this.started = true;

		const display = window.matchMedia('(display-mode: standalone)').matches;
		({ ios: this.ios, standalone: this.standalone } = detectInstallEnvironment(navigator, display));

		window.addEventListener('beforeinstallprompt', (event) => {
			event.preventDefault();
			this.installEvent = event as BeforeInstallPromptEvent;
		});
		window.addEventListener('appinstalled', () => {
			this.installEvent = null;
			this.standalone = true;
		});

		pb.authStore.onChange((token) => {
			if (token === '') this.clearRuntimeCaches();
		});

		void this.register();
	}

	async install() {
		const event = this.installEvent;
		if (!event) return;
		this.installEvent = null;
		await event.prompt();
		await event.userChoice;
	}

	/** Activates the waiting build (the page reloads when it takes over), or just reloads. */
	applyUpdate() {
		const waiting = this.registration?.waiting;
		if (!waiting) {
			location.reload();
			return;
		}
		this.reloadRequested = true;
		waiting.postMessage({ type: 'SKIP_WAITING' });
	}

	private async register() {
		if (import.meta.env.DEV || !('serviceWorker' in navigator)) return;
		if (wantsNoServiceWorker(location.search)) {
			await this.unregisterEverything();
			return;
		}

		try {
			this.registration = await navigator.serviceWorker.register(WORKER_URL, { type: 'module' });
		} catch {
			return;
		}
		this.watch(this.registration);

		navigator.serviceWorker.addEventListener('controllerchange', () => this.onControllerChange());
		setInterval(() => void this.checkForUpdate(), UPDATE_CHECK_MS);
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') void this.checkForUpdate(FOCUS_CHECK_MIN_GAP_MS);
		});
	}

	/**
	 * A waiting worker only means "update" when an older one already controls the page; on the
	 * first install there is nothing to switch from, so there is no prompt.
	 */
	private watch(registration: ServiceWorkerRegistration) {
		const offerIfUpdate = (worker: ServiceWorker | null) => {
			if (worker && navigator.serviceWorker.controller) this.updateReady = true;
		};
		offerIfUpdate(registration.waiting);
		registration.addEventListener('updatefound', () => {
			const installing = registration.installing;
			installing?.addEventListener('statechange', () => {
				if (installing.state === 'installed') offerIfUpdate(installing);
			});
		});
	}

	private onControllerChange() {
		if (!this.reloadRequested) {
			// another tab applied the update: this one still runs the old build until it reloads
			this.updateReady = true;
			return;
		}
		const last = Number(sessionStorage.getItem(LAST_RELOAD_KEY)) || null;
		if (!mayReloadForUpdate(last, Date.now())) return;
		sessionStorage.setItem(LAST_RELOAD_KEY, String(Date.now()));
		location.reload();
	}

	private async checkForUpdate(minGapMs = 0) {
		const now = Date.now();
		if (!this.registration || now - this.lastUpdateCheck < minGapMs) return;
		this.lastUpdateCheck = now;
		try {
			await this.registration.update();
		} catch {
			// offline: the next check retries
		}
	}

	private clearRuntimeCaches() {
		navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_RUNTIME_CACHES' });
	}

	private async unregisterEverything() {
		for (const registration of await navigator.serviceWorker.getRegistrations()) {
			await registration.unregister();
		}
		for (const key of await caches.keys()) await caches.delete(key);
	}
}

export const pwa = new Pwa();
