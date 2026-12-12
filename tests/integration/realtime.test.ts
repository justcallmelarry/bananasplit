/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { createGroup, type TestGroup, type TestUser } from './fixtures.js';
import { createUser, pbUrl } from './harness.js';

type Seen = { event: string; data: { action: string; record: Record<string, unknown> } };

/**
 * A PocketBase realtime client the way the SDK's is, without an EventSource: opens the stream,
 * subscribes with the filters the app uses and collects what arrives.
 */
async function listen(user: TestUser, topics: string[]) {
	const controller = new AbortController();
	const seen: Seen[] = [];
	const response = await fetch(`${pbUrl()}/api/realtime`, {
		signal: controller.signal,
		headers: { accept: 'text/event-stream' }
	});
	const reader = response.body!.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	const { promise: connected, resolve: clientId } = Promise.withResolvers<string>();

	void (async () => {
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) return;
				buffer += decoder.decode(value, { stream: true });
				for (let end = buffer.indexOf('\n\n'); end !== -1; end = buffer.indexOf('\n\n')) {
					const block = buffer.slice(0, end);
					buffer = buffer.slice(end + 2);
					const field = (name: string) =>
						block.match(new RegExp(`^${name}:(.*)$`, 'm'))?.[1]?.trim() ?? '';
					if (field('event') === 'PB_CONNECT') clientId(field('id'));
					else if (field('event')) {
						seen.push({ event: field('event'), data: JSON.parse(field('data') || '{}') });
					}
				}
			}
		} catch {
			// aborted by close()
		}
	})();

	const subscribed = await fetch(`${pbUrl()}/api/realtime`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', authorization: user.pb.authStore.token },
		body: JSON.stringify({ clientId: await connected, subscriptions: topics })
	});
	expect(subscribed.status).toBe(204);
	return { seen, close: () => controller.abort() };
}

/** The topic the SDK builds for `collection.subscribe('*', cb, { filter })`. */
const topic = (collection: string, groupId: string) =>
	`${collection}/*?options=${encodeURIComponent(
		JSON.stringify({ query: { filter: `group = "${groupId}"` } })
	)}`;

const groupTopics = (group: TestGroup) => [
	topic('activities', group.group.id),
	topic('expenses', group.group.id),
	topic('participants', group.group.id),
	`groups/${group.group.id}`
];

const settle = () => new Promise((resolve) => setTimeout(resolve, 400));

async function setup() {
	const member = await createUser(undefined, { name: 'Mia' });
	const other = await createUser(undefined, { name: 'Otto' });
	const stranger = await createUser(undefined, { name: 'Sam' });
	const mine = await createGroup(member, [other], { name: 'Mine' });
	const elsewhere = await createGroup(other, [], { name: 'Elsewhere' });
	return { member, other, stranger, mine, elsewhere };
}

const expenseBody = (g: TestGroup, payer: TestUser, title: string) => {
	const participant = g.participantOf[payer.user.id];
	return {
		expenseDate: '2026-12-12',
		title,
		amount: 1000,
		paidBy: participant.id,
		paidFor: Object.values(g.participantOf).map((p) => ({ participant: p.id, shares: 100 })),
		splitMode: 'EVENLY'
	};
};

describe('realtime nudges (bananasplit#44)', () => {
	it('tell a member of changes to the group they watch, and only that group', async () => {
		const s = await setup();
		const stream = await listen(s.member, groupTopics(s.mine));
		try {
			await s.other.pb.send(`/api/bananasplit/groups/${s.mine.group.id}/expenses`, {
				method: 'POST',
				body: expenseBody(s.mine, s.other, 'Dinner')
			});
			await s.other.pb.send(`/api/bananasplit/groups/${s.elsewhere.group.id}/expenses`, {
				method: 'POST',
				body: expenseBody(s.elsewhere, s.other, 'Secret')
			});
			await settle();

			const collections = stream.seen.map((e) => e.event.split('/')[0]);
			expect(collections).toContain('expenses');
			expect(collections).toContain('activities');
			const titles = stream.seen.map((e) => e.data.record.title ?? e.data.record.data);
			expect(titles).toContain('Dinner');
			expect(titles).not.toContain('Secret');

			const activity = stream.seen.find((e) => e.event.startsWith('activities'))!;
			expect(activity.data).toMatchObject({
				action: 'create',
				record: { activity_type: 'CREATE_EXPENSE', user: s.other.user.id, group: s.mine.group.id }
			});
		} finally {
			stream.close();
		}
	});

	it('tell a member when the group itself or its participants change', async () => {
		const s = await setup();
		const stream = await listen(s.member, groupTopics(s.mine));
		try {
			await s.member.pb.send(`/api/bananasplit/groups/${s.mine.group.id}`, {
				method: 'PUT',
				body: {
					name: 'Renamed',
					information: '',
					currency: '€',
					currencyCode: 'EUR',
					participants: Object.values(s.mine.participantOf).map((p) => ({ id: p.id, name: p.name }))
				}
			});
			await settle();
			const events = stream.seen.map((e) => e.event.split('/')[0]);
			expect(events).toContain('groups');
		} finally {
			stream.close();
		}
	});

	it('tell a stranger nothing, even when they ask for the group', async () => {
		const s = await setup();
		const stream = await listen(s.stranger, groupTopics(s.mine));
		try {
			await s.member.pb.send(`/api/bananasplit/groups/${s.mine.group.id}/expenses`, {
				method: 'POST',
				body: expenseBody(s.mine, s.member, 'Dinner')
			});
			await settle();
			expect(stream.seen).toEqual([]);
		} finally {
			stream.close();
		}
	});

	it('stop telling someone who left the group', async () => {
		const s = await setup();
		const stream = await listen(s.other, groupTopics(s.mine));
		try {
			await s.other.pb.send(`/api/bananasplit/groups/${s.mine.group.id}/leave`, { method: 'POST' });
			await settle();
			const before = stream.seen.length;
			await s.member.pb.send(`/api/bananasplit/groups/${s.mine.group.id}/expenses`, {
				method: 'POST',
				body: expenseBody(s.mine, s.member, 'After they left')
			});
			await settle();
			expect(stream.seen.slice(before)).toEqual([]);
		} finally {
			stream.close();
		}
	});
});
