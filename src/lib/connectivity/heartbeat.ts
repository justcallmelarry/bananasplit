export const HEALTH_PATH = '/api/health';
export const PROBE_TIMEOUT_MS = 5000;
export const BACKOFF_BASE_MS = 2000;
export const BACKOFF_MAX_MS = 60_000;
export const IDLE_CHECK_MS = 60_000;

/** The wait before the next probe after `failures` failed ones in a row (1 = the first failure). */
export function backoffDelay(failures: number, baseMs = BACKOFF_BASE_MS, maxMs = BACKOFF_MAX_MS) {
	if (failures < 1) return baseMs;
	return Math.min(maxMs, baseMs * 2 ** (failures - 1));
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Pick<Response, 'ok' | 'json'>>;

/**
 * Asks the server whether it is really there. Any answer that is not PocketBase's health JSON
 * (a captive portal's login page, a proxy error) counts as unreachable.
 */
export async function probeServer(
	fetchImpl: FetchLike,
	origin: string,
	timeoutMs = PROBE_TIMEOUT_MS
): Promise<boolean> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const response = await fetchImpl(`${origin}${HEALTH_PATH}`, {
			cache: 'no-store',
			signal: controller.signal
		});
		if (!response.ok) return false;
		const body = (await response.json()) as { code?: unknown };
		return body.code === 200;
	} catch {
		return false;
	} finally {
		clearTimeout(timer);
	}
}

export type Timers = {
	set(callback: () => void, ms: number): unknown;
	clear(handle: unknown): void;
};

export type HeartbeatOptions = {
	probe: () => Promise<boolean>;
	onResult: (reachable: boolean) => void;
	timers?: Timers;
	idleMs?: number;
	baseMs?: number;
	maxMs?: number;
};

const realTimers: Timers = {
	set: (callback, ms) => setTimeout(callback, ms),
	clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
};

/**
 * Probes the server on a schedule: every `idleMs` while it answers, and with exponential backoff
 * while it does not, so a long outage costs a request a minute rather than a storm. `check()`
 * probes now (an `online` event, the tab coming back); `note()` feeds in what real requests saw so
 * a failed sync starts the backoff without waiting for the next probe.
 */
export class Heartbeat {
	private failures = 0;
	private timer: unknown = null;
	private running = false;
	private inFlight: Promise<boolean> | null = null;
	private readonly timers: Timers;
	private readonly idleMs: number;
	private readonly baseMs: number;
	private readonly maxMs: number;

	constructor(private readonly options: HeartbeatOptions) {
		this.timers = options.timers ?? realTimers;
		this.idleMs = options.idleMs ?? IDLE_CHECK_MS;
		this.baseMs = options.baseMs ?? BACKOFF_BASE_MS;
		this.maxMs = options.maxMs ?? BACKOFF_MAX_MS;
	}

	get failureCount() {
		return this.failures;
	}

	start() {
		if (this.running) return;
		this.running = true;
		void this.check();
	}

	stop() {
		this.running = false;
		this.cancelTimer();
	}

	/** Probes now. A probe already under way answers for everyone who asks meanwhile. */
	check(): Promise<boolean> {
		this.inFlight ??= this.probeOnce().finally(() => {
			this.inFlight = null;
		});
		return this.inFlight;
	}

	/** Records the outcome of a real request. */
	note(reachable: boolean) {
		this.record(reachable);
	}

	private async probeOnce(): Promise<boolean> {
		const reachable = await this.options.probe();
		this.record(reachable);
		return reachable;
	}

	private record(reachable: boolean) {
		this.failures = reachable ? 0 : this.failures + 1;
		this.options.onResult(reachable);
		if (this.running) this.schedule(reachable ? this.idleMs : this.delay());
	}

	private delay() {
		return backoffDelay(this.failures, this.baseMs, this.maxMs);
	}

	private schedule(ms: number) {
		this.cancelTimer();
		this.timer = this.timers.set(() => {
			this.timer = null;
			void this.check();
		}, ms);
	}

	private cancelTimer() {
		if (this.timer === null) return;
		this.timers.clear(this.timer);
		this.timer = null;
	}
}
