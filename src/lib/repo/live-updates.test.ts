import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityRow } from '../db/types.js';
import { BATCH_MS, LiveUpdates, POLL_MS } from './live-updates.js';
import type { GroupStream, RealtimeEvent, RealtimeSource } from './realtime.js';

class FakeSource implements RealtimeSource {
	streams = new Map<string, GroupStream>();
	stopped: string[] = [];

	watchGroup(groupId: string, stream: GroupStream) {
		this.streams.set(groupId, stream);
		return () => {
			this.streams.delete(groupId);
			this.stopped.push(groupId);
		};
	}

	stream(groupId: string) {
		return this.streams.get(groupId)!;
	}
}

const event = (
	collection: RealtimeEvent['collection'],
	record: Record<string, unknown> = {},
	action: RealtimeEvent['action'] = 'update'
): RealtimeEvent => ({ collection, action, record: { id: 'r1', ...record } });

const activity = (id: string, user: string) =>
	event(
		'activities',
		{ id, user, group: 'g1', time: '2026-12-12 10:00:00.000Z', activity_type: 'CREATE_EXPENSE' },
		'create'
	);

function setup(known: (e: RealtimeEvent) => boolean = () => false) {
	const source = new FakeSource();
	const refresh = vi.fn(async (_groupId: string) => {});
	let visible = true;
	const live = new LiveUpdates({
		source,
		userId: 'me',
		refresh,
		isKnown: async (_id, e) => known(e),
		visible: () => visible
	});
	return { source, refresh, live, hide: () => (visible = false) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('LiveUpdates', () => {
	it('answers a burst of events with one pull', async () => {
		const { source, refresh, live } = setup();
		live.watch('g1');
		const stream = source.stream('g1');
		stream.onEvent(event('expenses'));
		stream.onEvent(event('participants'));
		stream.onEvent(event('activities'));
		await vi.advanceTimersByTimeAsync(BATCH_MS - 1);
		expect(refresh).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(refresh).toHaveBeenCalledTimes(1);
		expect(refresh).toHaveBeenCalledWith('g1');

		stream.onEvent(event('expenses'));
		await vi.advanceTimersByTimeAsync(BATCH_MS);
		expect(refresh).toHaveBeenCalledTimes(2);
	});

	it('does not pull for events that only echo what the mirror already holds', async () => {
		const { source, refresh, live } = setup((e) => e.collection !== 'participants');
		live.watch('g1');
		const stream = source.stream('g1');
		stream.onEvent(event('expenses'));
		stream.onEvent(event('activities'));
		await vi.advanceTimersByTimeAsync(BATCH_MS);
		expect(refresh).not.toHaveBeenCalled();

		stream.onEvent(event('participants'));
		await vi.advanceTimersByTimeAsync(BATCH_MS);
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it('tells of other people’s log entries after the pull, once each, never of your own', async () => {
		const { source, refresh, live } = setup();
		const heard: ActivityRow[] = [];
		const order: string[] = [];
		refresh.mockImplementation(async () => void order.push('pull'));
		live.watch('g1', (a) => {
			order.push('told');
			heard.push(a);
		});
		const stream = source.stream('g1');
		stream.onEvent(activity('a1', 'someone'));
		stream.onEvent(activity('a2', 'me'));
		stream.onEvent(activity('a1', 'someone'));
		stream.onEvent(event('activities', { id: 'a3', user: 'someone' }, 'update'));
		await vi.advanceTimersByTimeAsync(BATCH_MS);
		expect(heard.map((a) => a.id)).toEqual(['a1']);
		expect(order).toEqual(['pull', 'told']);

		stream.onEvent(activity('a1', 'someone'));
		await vi.advanceTimersByTimeAsync(BATCH_MS);
		expect(heard).toHaveLength(1);
	});

	it('pulls again when the stream comes back, but not on its first connection', async () => {
		const { source, refresh, live } = setup();
		live.watch('g1');
		const stream = source.stream('g1');
		stream.onConnected();
		expect(refresh).not.toHaveBeenCalled();
		stream.onDisconnected();
		stream.onConnected();
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it('polls every minute while the stream is down and the tab is visible', async () => {
		const { source, refresh, live, hide } = setup();
		live.watch('g1');
		await vi.advanceTimersByTimeAsync(POLL_MS);
		expect(refresh).toHaveBeenCalledTimes(1);

		source.stream('g1').onConnected();
		await vi.advanceTimersByTimeAsync(POLL_MS * 3);
		expect(refresh).toHaveBeenCalledTimes(1);

		source.stream('g1').onDisconnected();
		hide();
		await vi.advanceTimersByTimeAsync(POLL_MS * 3);
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it('leaves nothing behind once stopped: no stream, no timers, no late pull', async () => {
		const { source, refresh, live } = setup();
		const stopA = live.watch('g1');
		const stopB = live.watch('g2');
		expect(live.active).toBe(2);

		source.stream('g1').onEvent(event('expenses'));
		stopA();
		stopA();
		expect(live.active).toBe(1);
		expect(source.stopped).toEqual(['g1']);

		stopB();
		expect(live.active).toBe(0);
		await vi.advanceTimersByTimeAsync(POLL_MS * 2);
		expect(refresh).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('stops everything on dispose', () => {
		const { source, live } = setup();
		live.watch('g1');
		live.watch('g2');
		live.dispose();
		expect(live.active).toBe(0);
		expect(source.streams.size).toBe(0);
	});

	it('survives a failing pull', async () => {
		const { source, refresh, live } = setup();
		refresh.mockRejectedValueOnce(new Error('offline'));
		live.watch('g1');
		source.stream('g1').onEvent(event('expenses'));
		await vi.advanceTimersByTimeAsync(BATCH_MS);
		source.stream('g1').onEvent(event('expenses'));
		await vi.advanceTimersByTimeAsync(BATCH_MS);
		expect(refresh).toHaveBeenCalledTimes(2);
	});
});
