/**
 * A per-key countdown that survives reloads, for "resend" buttons (server rate limits are the
 * real limit; this keeps people from hitting them).
 */
export class Cooldown {
	remaining = $state(0);
	#timer: ReturnType<typeof setInterval> | undefined;
	#key: string;
	#seconds: number;
	#storage: Storage;
	#now: () => number;

	constructor(
		key: string,
		seconds = 60,
		storage: Storage = localStorage,
		now: () => number = Date.now
	) {
		this.#key = `bananasplit:cooldown:${key}`;
		this.#seconds = seconds;
		this.#storage = storage;
		this.#now = now;
		this.#tick();
	}

	get active() {
		return this.remaining > 0;
	}

	start() {
		this.#storage.setItem(this.#key, String(this.#now() + this.#seconds * 1000));
		this.#tick();
	}

	stop() {
		clearInterval(this.#timer);
		this.#timer = undefined;
	}

	#tick = () => {
		const until = Number(this.#storage.getItem(this.#key) ?? 0);
		this.remaining = Math.max(0, Math.ceil((until - this.#now()) / 1000));
		if (this.remaining === 0) {
			this.#storage.removeItem(this.#key);
			this.stop();
		} else {
			this.#timer ??= setInterval(this.#tick, 1000);
		}
	};
}
