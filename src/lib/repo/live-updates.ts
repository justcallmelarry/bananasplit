import type { ActivityRow } from '../db/types.js';
import { activityRow } from './pb-rows.js';
import type { RealtimeEvent, RealtimeSource } from './realtime.js';

/** Events that arrive close together are answered with one pull. */
export const BATCH_MS = 300;
/** Without a live stream the open group is checked this often, while the tab is visible. */
export const POLL_MS = 60_000;

export type LiveUpdatesDeps = {
	source: RealtimeSource;
	userId: string;
	/** Pulls the group from the change feed. */
	refresh(groupId: string): Promise<unknown>;
	/** Whether the mirror already holds what the event announces (an echo of our own write). */
	isKnown(groupId: string, event: RealtimeEvent): Promise<boolean>;
	visible(): boolean;
};

/**
 * Keeps the group on screen current while other people use it. PocketBase's stream is only a
 * nudge, "something changed here": the data itself always comes from the change feed, the same
 * path a reconnection and the offline catch-up use. When the stream is down (blocked by a proxy,
 * say) the group is pulled every minute while the tab is visible instead.
 */
export class LiveUpdates {
	private readonly stops = new Set<() => void>();

	constructor(private readonly deps: LiveUpdatesDeps) {}

	/** How many groups are being watched; zero once everything was stopped. */
	get active(): number {
		return this.stops.size;
	}

	/**
	 * Watches `groupId` until the returned function is called. `onOthersActivity` hears of each log
	 * entry somebody else wrote, after the group was pulled, so the names in it are known.
	 */
	watch(groupId: string, onOthersActivity?: (activity: ActivityRow) => void): () => void {
		const { source, userId, refresh, isKnown, visible } = this.deps;
		let connected = false;
		let everConnected = false;
		let batch: RealtimeEvent[] = [];
		let timer: ReturnType<typeof setTimeout> | null = null;
		const told = new Set<string>();

		async function flush() {
			timer = null;
			const events = batch;
			batch = [];
			const known = await Promise.all(events.map((event) => isKnown(groupId, event)));
			if (known.some((isEcho) => !isEcho)) await refresh(groupId);
			for (const { collection, action, record } of events) {
				if (collection !== 'activities' || action !== 'create') continue;
				if (record.user === userId || told.has(record.id)) continue;
				told.add(record.id);
				onOthersActivity?.(activityRow(record as never));
			}
		}

		const stopStream = source.watchGroup(groupId, {
			onEvent(event) {
				batch.push(event);
				timer ??= setTimeout(() => void flush().catch(() => {}), BATCH_MS);
			},
			onConnected() {
				connected = true;
				// Whatever happened while the stream was down is missed by it, never by the feed.
				if (everConnected) void refresh(groupId).catch(() => {});
				everConnected = true;
			},
			onDisconnected() {
				connected = false;
			}
		});
		const poll = setInterval(() => {
			if (!connected && visible()) void refresh(groupId).catch(() => {});
		}, POLL_MS);

		const stop = () => {
			if (!this.stops.delete(stop)) return;
			stopStream();
			clearInterval(poll);
			if (timer) clearTimeout(timer);
			batch = [];
		};
		this.stops.add(stop);
		return stop;
	}

	/** Stops every watch, for example when the user signs out. */
	dispose(): void {
		for (const stop of [...this.stops]) stop();
	}
}
