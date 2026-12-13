import { getContext, setContext } from 'svelte';
import type { GroupStore } from '../repo/group-store.svelte.js';
import { findActiveParticipant } from './shell.js';

const KEY = Symbol('bananasplit:group');

/**
 * What every page inside `/groups/[groupId]` shares: the group's store and who the signed-in
 * user is in it. Takes getters so it follows the route parameter and the session.
 */
export class GroupContext {
	constructor(
		private readonly getStore: () => GroupStore,
		private readonly getUserId: () => string | null | undefined
	) {}

	get store() {
		return this.getStore();
	}

	get group() {
		return this.store.group;
	}

	get participants() {
		return this.store.participants;
	}

	/** The group is scheduled for deletion: it can be read but nothing in it can change. */
	get readOnly() {
		return Boolean(this.group?.delete_at);
	}

	/** The owner archived the group: it stays editable, but the totals leave it out. */
	get archived() {
		return Boolean(this.group?.archived_at);
	}

	/** The participant linked to the signed-in user; undefined only if the link is missing. */
	get activeParticipant() {
		return findActiveParticipant(this.store.participants, this.getUserId());
	}
}

export const setGroupContext = (context: GroupContext) => setContext(KEY, context);

export const getGroupContext = () => getContext<GroupContext>(KEY);
