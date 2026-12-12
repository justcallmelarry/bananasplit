import type PocketBase from 'pocketbase';
import type { GroupStream, RealtimeCollection, RealtimeEvent, RealtimeSource } from './realtime.js';

/**
 * PocketBase's server-sent events, for the one group on screen. Every topic carries the group as
 * a filter and the collection rules decide what each member is told, so a stranger gets nothing.
 *
 * The SDK shares one stream per client, and a subscribe call settles only once that stream is up,
 * which may never happen when something blocks it. So nothing waits for it, and stopping clears
 * the SDK's own list rather than relying on the handles that call would have returned.
 */
export class PocketBaseRealtime implements RealtimeSource {
	private stopCurrent: (() => void) | null = null;

	constructor(private readonly pb: PocketBase) {}

	watchGroup(groupId: string, stream: GroupStream): () => void {
		this.stopCurrent?.();
		let active = true;
		const { pb } = this;
		const filter = pb.filter('group = {:group}', { group: groupId });
		const forward = (collection: RealtimeCollection) => (data: unknown) => {
			const { action, record } = data as {
				action: RealtimeEvent['action'];
				record?: { id: string };
			};
			if (active && record) stream.onEvent({ collection, action, record });
		};
		pb.realtime.onDisconnect = (subscriptions) => {
			if (active && subscriptions.length > 0) stream.onDisconnected();
		};
		const started = [
			pb.realtime.subscribe('PB_CONNECT', () => active && stream.onConnected()),
			pb.collection('activities').subscribe('*', forward('activities'), { filter }),
			pb.collection('expenses').subscribe('*', forward('expenses'), { filter }),
			pb.collection('participants').subscribe('*', forward('participants'), { filter }),
			pb.collection('groups').subscribe(groupId, forward('groups'))
		];
		for (const promise of started) promise.catch(() => {});

		const stop = () => {
			if (!active) return;
			active = false;
			pb.realtime.onDisconnect = undefined;
			this.stopCurrent = null;
			void pb.realtime.unsubscribe().catch(() => {});
		};
		this.stopCurrent = stop;
		return stop;
	}
}
