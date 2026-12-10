import { describe, expect, it, vi } from 'vitest';
import {
	backoffDelay,
	BACKOFF_BASE_MS,
	BACKOFF_MAX_MS,
	Heartbeat,
	IDLE_CHECK_MS,
	probeServer,
	type Timers
} from './heartbeat.js';

function manualTimers() {
	const pending = new Map<number, { callback: () => void; ms: number }>();
	let next = 1;
	const timers: Timers = {
		set(callback, ms) {
			const id = next++;
			pending.set(id, { callback, ms });
			return id;
		},
		clear(handle) {
			pending.delete(handle as number);
		}
	};
	return {
		timers,
		pending,
		/** Fires the one scheduled callback and returns the delay it had. */
		async fire() {
			const [[id, { callback, ms }]] = [...pending];
			pending.delete(id);
			callback();
			await Promise.resolve();
			await Promise.resolve();
			return ms;
		}
	};
}

const health = (body: unknown, ok = true) => ({ ok, json: async () => body });

describe('backoffDelay', () => {
	it('doubles from the base up to the cap', () => {
		const delays = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => backoffDelay(n));
		expect(delays).toEqual([2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000, 60_000]);
		expect(delays[0]).toBe(BACKOFF_BASE_MS);
		expect(Math.max(...delays)).toBe(BACKOFF_MAX_MS);
	});

	it('uses the base before any failure', () => {
		expect(backoffDelay(0)).toBe(BACKOFF_BASE_MS);
	});
});

describe('probeServer', () => {
	it('is reachable when PocketBase answers its health JSON', async () => {
		const fetchImpl = vi.fn(async () => health({ code: 200, message: 'API is healthy.' }));
		expect(await probeServer(fetchImpl, 'https://app.test')).toBe(true);
		expect(fetchImpl).toHaveBeenCalledWith(
			'https://app.test/api/health',
			expect.objectContaining({ cache: 'no-store' })
		);
	});

	it('is unreachable when the request fails', async () => {
		const fetchImpl = vi.fn(async () => {
			throw new TypeError('Failed to fetch');
		});
		expect(await probeServer(fetchImpl, 'https://app.test')).toBe(false);
	});

	it('is unreachable on an error status', async () => {
		expect(await probeServer(async () => health({ code: 502 }, false), '')).toBe(false);
	});

	it('is unreachable when a captive portal answers 200 with something else', async () => {
		const portal = {
			ok: true,
			json: async () => {
				throw new SyntaxError('Unexpected token <');
			}
		};
		expect(await probeServer(async () => portal, '')).toBe(false);
		expect(await probeServer(async () => health({ hello: 'wifi' }), '')).toBe(false);
	});

	it('gives up when the server does not answer in time', async () => {
		vi.useFakeTimers();
		try {
			const hang = (_url: string, init?: RequestInit) =>
				new Promise<never>((_resolve, reject) => {
					init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted')));
				});
			const result = probeServer(hang, '', 5000);
			await vi.advanceTimersByTimeAsync(5000);
			expect(await result).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('Heartbeat', () => {
	function setup(results: boolean[]) {
		const clock = manualTimers();
		const seen: boolean[] = [];
		const probe = vi.fn(async () => results.shift() ?? true);
		const beat = new Heartbeat({
			probe,
			onResult: (reachable) => seen.push(reachable),
			timers: clock.timers
		});
		return { clock, seen, probe, beat };
	}

	it('probes on start and again after the idle interval while the server answers', async () => {
		const { clock, seen, probe, beat } = setup([true, true]);
		beat.start();
		await Promise.resolve();
		await Promise.resolve();
		expect(probe).toHaveBeenCalledTimes(1);
		expect(await clock.fire()).toBe(IDLE_CHECK_MS);
		expect(probe).toHaveBeenCalledTimes(2);
		expect(seen).toEqual([true, true]);
		beat.stop();
	});

	it('backs off exponentially while the server does not answer and resets on success', async () => {
		const { clock, beat } = setup([false, false, false, true, false, true]);
		beat.start();
		await Promise.resolve();
		await Promise.resolve();
		const delays: number[] = [];
		for (let i = 0; i < 4; i++) delays.push(await clock.fire());
		expect(delays).toEqual([2000, 4000, 8000, IDLE_CHECK_MS]);
		expect(beat.failureCount).toBe(1);
		expect(await clock.fire()).toBe(2000);
		beat.stop();
	});

	it('shares one probe between callers that ask while it runs', async () => {
		const { probe, beat } = setup([true]);
		await Promise.all([beat.check(), beat.check(), beat.check()]);
		expect(probe).toHaveBeenCalledTimes(1);
	});

	it('lets a failed real request start the backoff and a successful one end it', async () => {
		const { clock, seen, beat } = setup([true]);
		beat.start();
		await Promise.resolve();
		await Promise.resolve();
		beat.note(false);
		expect(seen).toEqual([true, false]);
		expect([...clock.pending.values()].map((t) => t.ms)).toEqual([2000]);
		beat.note(true);
		expect([...clock.pending.values()].map((t) => t.ms)).toEqual([IDLE_CHECK_MS]);
		beat.stop();
		expect(clock.pending.size).toBe(0);
	});

	it('schedules nothing after stop', async () => {
		const { clock, beat } = setup([false]);
		beat.start();
		beat.stop();
		await Promise.resolve();
		await Promise.resolve();
		expect(clock.pending.size).toBe(0);
	});
});
