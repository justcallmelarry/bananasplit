import { describe, expect, it, vi } from 'vitest';
import { Connectivity, type ConnectivityEnv } from './connectivity.svelte.js';

function setup(options: { browserOnline?: boolean; reachable?: boolean } = {}) {
	let browserOnline = options.browserOnline ?? true;
	let reachable = options.reachable ?? true;
	let now = 1000;
	const handlers = new Map<string, () => void>();
	const probe = vi.fn(async () => reachable);
	const env: ConnectivityEnv = {
		browserOnline: () => browserOnline,
		probe,
		now: () => now,
		addEventListener: (type, handler) => handlers.set(type, handler)
	};
	const connectivity = new Connectivity(env);
	const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
	return {
		connectivity,
		probe,
		settle,
		setReachable: (value: boolean) => (reachable = value),
		setNow: (value: number) => (now = value),
		fire: (type: string) => {
			if (type === 'online') browserOnline = true;
			if (type === 'offline') browserOnline = false;
			handlers.get(type)?.();
		}
	};
}

describe('Connectivity', () => {
	it('is offline from the start when the browser says so', async () => {
		const { connectivity } = setup({ browserOnline: false, reachable: false });
		connectivity.start();
		expect(connectivity.online).toBe(false);
	});

	it('goes offline at once on the offline event and records nothing as success', async () => {
		const { connectivity, fire, settle } = setup();
		connectivity.start();
		await settle();
		expect(connectivity.online).toBe(true);
		expect(connectivity.lastSuccessAt).toBe(1000);
		fire('offline');
		expect(connectivity.online).toBe(false);
	});

	it('stays offline behind a captive portal: the browser says online but the probe fails', async () => {
		const { connectivity, fire, setReachable, settle } = setup({ browserOnline: false });
		setReachable(false);
		connectivity.start();
		await settle();
		fire('online');
		await settle();
		expect(connectivity.online).toBe(false);
	});

	it('comes back only once the probe succeeds, and then tells the listeners once', async () => {
		const { connectivity, fire, setReachable, settle, setNow } = setup();
		const reconnected = vi.fn();
		connectivity.onReconnect(reconnected);
		connectivity.start();
		await settle();
		fire('offline');
		setReachable(false);
		fire('online');
		await settle();
		expect(connectivity.online).toBe(false);
		expect(reconnected).not.toHaveBeenCalled();

		setReachable(true);
		setNow(5000);
		await connectivity.check();
		expect(connectivity.online).toBe(true);
		expect(connectivity.lastSuccessAt).toBe(5000);
		expect(reconnected).toHaveBeenCalledTimes(1);

		await connectivity.check();
		expect(reconnected).toHaveBeenCalledTimes(1);
	});

	it('goes offline when a real request fails and the probe fails too, online again when one succeeds', async () => {
		const { connectivity, setReachable, settle } = setup();
		connectivity.start();
		await settle();
		setReachable(false);
		connectivity.reportFailure();
		await settle();
		expect(connectivity.online).toBe(false);
		connectivity.reportSuccess();
		expect(connectivity.online).toBe(true);
	});

	it('stays online when one request fails but the server answers the probe, without a reconnect', async () => {
		const { connectivity, probe, settle } = setup();
		const reconnected = vi.fn();
		connectivity.onReconnect(reconnected);
		connectivity.start();
		await settle();
		probe.mockClear();
		for (let i = 0; i < 5; i++) {
			connectivity.reportFailure();
			connectivity.reportSuccess();
		}
		await settle();
		expect(connectivity.online).toBe(true);
		expect(reconnected).not.toHaveBeenCalled();
		expect(probe).toHaveBeenCalledTimes(1);
	});

	it('stops notifying an unsubscribed listener', async () => {
		const { connectivity, fire, settle } = setup();
		const listener = vi.fn();
		const off = connectivity.onReconnect(listener);
		connectivity.start();
		await settle();
		off();
		fire('offline');
		fire('online');
		await settle();
		expect(listener).not.toHaveBeenCalled();
	});
});
