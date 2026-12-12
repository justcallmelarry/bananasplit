export type RealtimeCollection = 'activities' | 'expenses' | 'participants' | 'groups';

/** A change PocketBase announced; the record is whatever it carries, never trusted for content. */
export type RealtimeEvent = {
	collection: RealtimeCollection;
	action: 'create' | 'update' | 'delete';
	record: Record<string, unknown> & { id: string };
};

export type GroupStream = {
	onEvent(event: RealtimeEvent): void;
	/** The stream is up: on the first connection and again after every reconnection. */
	onConnected(): void;
	/** The stream broke; it keeps trying to come back by itself. */
	onDisconnected(): void;
};

/** Where "something changed in this group" comes from. Only a nudge: data is pulled from the feed. */
export type RealtimeSource = {
	/** Starts streaming one group's events; the returned function stops it. */
	watchGroup(groupId: string, stream: GroupStream): () => void;
};
