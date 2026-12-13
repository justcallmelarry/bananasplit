import { Heartbeat, probeServer } from './heartbeat.js';

export type ConnectivityEnv = {
	/** `navigator.onLine`, which is true on a captive portal and flaky links. */
	browserOnline: () => boolean;
	probe: () => Promise<boolean>;
	now: () => number;
	addEventListener: (type: 'online' | 'offline' | 'visibilitychange', handler: () => void) => void;
};

/**
 * Whether the server can really be reached. `navigator.onLine` alone says "online" behind a
 * captive portal, so a heartbeat against `/api/health` decides; the browser's events only make
 * it check sooner. `online` flips back to true only after a probe or a real request succeeded.
 */
export class Connectivity {
	online = $state(true);
	/** When the server last answered a probe or a request, 0 before the first. */
	lastSuccessAt = $state(0);

	private browserOnline = true;
	private started = false;
	private readonly heartbeat: Heartbeat;
	private readonly reconnectListeners = new Set<() => void>();

	constructor(private readonly env: ConnectivityEnv) {
		this.heartbeat = new Heartbeat({
			probe: env.probe,
			onResult: (reachable) => this.apply(reachable)
		});
	}

	/** Browser only. Safe to call more than once. */
	start() {
		if (this.started) return;
		this.started = true;
		this.browserOnline = this.env.browserOnline();
		this.online = this.browserOnline;

		this.env.addEventListener('online', () => {
			this.browserOnline = true;
			void this.heartbeat.check();
		});
		this.env.addEventListener('offline', () => {
			this.browserOnline = false;
			this.setOnline(false);
		});
		this.env.addEventListener('visibilitychange', () => {
			if (!this.online) void this.heartbeat.check();
		});
		this.heartbeat.start();
	}

	/** A real request got an answer from the server. */
	reportSuccess() {
		this.heartbeat.note(true);
	}

	/**
	 * A real request got no answer at all. That alone does not mean offline: one endpoint can fail
	 * while the rest answer, and flipping to offline there would make every later success a
	 * "reconnect" that refreshes everything and resends at once, in a loop. The probe decides.
	 */
	reportFailure() {
		void this.heartbeat.check();
	}

	/** Probes now, for example before retrying something. */
	check() {
		return this.heartbeat.check();
	}

	/** `listener` runs each time the server becomes reachable again. Returns the unsubscribe. */
	onReconnect(listener: () => void): () => void {
		this.reconnectListeners.add(listener);
		return () => this.reconnectListeners.delete(listener);
	}

	private apply(reachable: boolean) {
		if (reachable) this.lastSuccessAt = this.env.now();
		this.setOnline(reachable && this.browserOnline);
	}

	private setOnline(online: boolean) {
		const was = this.online;
		this.online = online;
		if (online && !was) for (const listener of this.reconnectListeners) listener();
	}
}

function browserEnv(): ConnectivityEnv {
	return {
		browserOnline: () => navigator.onLine,
		probe: () => probeServer((input, init) => fetch(input, init), window.location.origin),
		now: Date.now,
		addEventListener: (type, handler) =>
			(type === 'visibilitychange' ? document : window).addEventListener(type, handler)
	};
}

export const connectivity = new Connectivity(
	typeof window === 'undefined'
		? {
				browserOnline: () => true,
				probe: async () => true,
				now: Date.now,
				addEventListener: () => {}
			}
		: browserEnv()
);
