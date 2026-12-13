/// <reference types="node" />
import { createServer, type Server } from 'node:http';
import { ClientResponseError } from 'pocketbase';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addGuest, createGroup, type TestUser } from './fixtures.js';
import { adminClient, client, createUser, restartPocketBase } from './harness.js';

type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };
type Message = { subscription: Subscription; payload: Record<string, string> };
type Status = 'ok' | 'gone' | 'failed';

const SECRET = 'test-push-secret';
const VAPID_PUBLIC_KEY = 'BTestPublicKey';
const KEYS = {
	p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
	auth: 'tBHItJI5svbpez7KI4CCXg'
};

const endpointOf = (name: string) => `https://push.example.test/${name}`;

async function fails(promise: Promise<unknown>): Promise<number> {
	try {
		await promise;
	} catch (err) {
		if (!(err instanceof ClientResponseError)) throw err;
		return err.status;
	}
	throw new Error('expected the request to fail');
}

const subscribe = (user: TestUser, endpoint: string, extra: Record<string, unknown> = {}) =>
	user.pb.send('/api/bananasplit/push/subscribe', {
		method: 'POST',
		body: { endpoint, keys: KEYS, ...extra }
	});

const unsubscribe = (user: TestUser, endpoint: string) =>
	user.pb.send('/api/bananasplit/push/unsubscribe', { method: 'POST', body: { endpoint } });

const endpointsOf = async (user: TestUser) =>
	(
		await user.pb.send<{ endpoints: string[] }>('/api/bananasplit/push/subscriptions', {
			method: 'GET'
		})
	).endpoints.sort();

const storedEndpoints = async () =>
	(await (await adminClient()).collection('push_subscriptions').getFullList()).map(
		(r) => r.endpoint as string
	);

describe('with the helper not configured', () => {
	it('reports no key, refuses subscriptions and sends nothing', async () => {
		const alice = await createUser(undefined, { name: 'Alice' });
		const config = (await fetch(`${(await adminClient()).baseURL}/api/bananasplit/config`).then(
			(res) => res.json()
		)) as { pushPublicKey: string };
		expect(config.pushPublicKey).toBe('');
		expect(await fails(subscribe(alice, endpointOf('off')))).toBe(403);
		expect(await endpointsOf(alice)).toEqual([]);
	});
});

describe('with the helper configured', () => {
	let stub: Server;
	const received: { secret: string | undefined; messages: Message[]; delay?: number }[] = [];
	let answer: (messages: Message[]) => { status: number; results?: { status: Status }[] };
	const everythingOk = (messages: Message[]) => ({
		status: 200,
		results: messages.map(() => ({ status: 'ok' as const }))
	});

	beforeAll(async () => {
		stub = createServer((request, response) => {
			const chunks: Buffer[] = [];
			request.on('data', (chunk) => chunks.push(chunk));
			request.on('end', () => {
				const { messages, delay } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
					messages: Message[];
					delay?: number;
				};
				received.push({ secret: request.headers['x-push-secret'] as string, messages, delay });
				if (delay) {
					response.writeHead(202, { 'content-type': 'application/json' });
					response.end(JSON.stringify({ queued: messages.length }));
					return;
				}
				const { status, results } = answer(messages);
				response.writeHead(status, { 'content-type': 'application/json' });
				response.end(JSON.stringify({ results }));
			});
		});
		await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve));
		const { port } = stub.address() as { port: number };
		await restartPocketBase({
			PUSH_SERVICE_URL: `http://127.0.0.1:${port}/`,
			PUSH_SERVICE_SECRET: SECRET,
			VAPID_PUBLIC_KEY
		});
	});

	afterAll(() => new Promise<void>((resolve) => stub.close(() => resolve())));

	beforeEach(() => {
		received.length = 0;
		answer = everythingOk;
	});

	async function world() {
		const alice = await createUser(undefined, { name: 'Alice' });
		const bob = await createUser(undefined, { name: 'Bob' });
		const carol = await createUser(undefined, { name: 'Carol' });
		const made = await createGroup(alice, [bob, carol], { name: 'Trip to Rome' });
		const guest = await addGuest(made.group, 'Gus');
		const tag = made.group.id;
		const endpoints = {
			alice: endpointOf(`${tag}-alice`),
			bob: endpointOf(`${tag}-bob`),
			bobTablet: endpointOf(`${tag}-bob-tablet`),
			carol: endpointOf(`${tag}-carol`)
		};
		await subscribe(alice, endpoints.alice);
		await subscribe(bob, endpoints.bob);
		await subscribe(bob, endpoints.bobTablet);
		const expenseBody = (title = 'Pizza') => ({
			expenseDate: '2026-09-01',
			title,
			amount: 2400,
			paidBy: made.participantOf[alice.user.id].id,
			paidFor: [
				{ participant: made.participantOf[alice.user.id].id, shares: 100 },
				{ participant: made.participantOf[bob.user.id].id, shares: 100 }
			],
			splitMode: 'EVENLY'
		});
		const expensesUrl = `/api/bananasplit/groups/${made.group.id}/expenses`;
		const addExpense = (user: TestUser, title?: string) =>
			user.pb.send<{ id: string }>(expensesUrl, { method: 'POST', body: expenseBody(title) });
		return { alice, bob, carol, guest, endpoints, expensesUrl, expenseBody, addExpense, ...made };
	}

	const sentTo = () =>
		received.flatMap((call) => call.messages).map((m) => m.subscription.endpoint);

	it('exposes the public key and nothing else about the setup', async () => {
		const config = (await fetch(`${(await adminClient()).baseURL}/api/bananasplit/config`).then(
			(res) => res.json()
		)) as Record<string, unknown>;
		expect(config.pushPublicKey).toBe(VAPID_PUBLIC_KEY);
		expect(JSON.stringify(config)).not.toContain(SECRET);
	});

	describe('subscriptions', () => {
		it('stores a subscription, lists it for its owner only and removes it', async () => {
			const ann = await createUser();
			const ben = await createUser();
			const endpoint = endpointOf(`list-${ann.user.id}`);

			await subscribe(ann, endpoint, { label: 'Pixel 9 / Chrome' });

			expect(await endpointsOf(ann)).toEqual([endpoint]);
			expect(await endpointsOf(ben)).toEqual([]);
			const stored = await (
				await adminClient()
			)
				.collection('push_subscriptions')
				.getFirstListItem(`endpoint = "${endpoint}"`);
			expect(stored).toMatchObject({
				user: ann.user.id,
				label: 'Pixel 9 / Chrome',
				...{ auth: KEYS.auth }
			});

			await unsubscribe(ben, endpoint);
			expect(await endpointsOf(ann)).toEqual([endpoint]);
			await unsubscribe(ann, endpoint);
			expect(await endpointsOf(ann)).toEqual([]);
			await unsubscribe(ann, endpoint);
		});

		it('moves an endpoint to whoever registers it last, so a shared browser is not notified twice', async () => {
			const ann = await createUser();
			const ben = await createUser();
			const endpoint = endpointOf(`shared-${ann.user.id}`);

			await subscribe(ann, endpoint);
			await subscribe(ben, endpoint);

			expect(await endpointsOf(ann)).toEqual([]);
			expect(await endpointsOf(ben)).toEqual([endpoint]);
		});

		it('registering the same endpoint again keeps one row and takes the new keys', async () => {
			const ann = await createUser();
			const endpoint = endpointOf(`again-${ann.user.id}`);
			await subscribe(ann, endpoint);
			await ann.pb.send('/api/bananasplit/push/subscribe', {
				method: 'POST',
				body: { endpoint, keys: { p256dh: 'new-key', auth: 'new-auth' } }
			});

			const rows = await (
				await adminClient()
			)
				.collection('push_subscriptions')
				.getFullList({ filter: `user = "${ann.user.id}"` });
			expect(rows).toHaveLength(1);
			expect(rows[0]).toMatchObject({ p256dh: 'new-key', auth: 'new-auth' });
		});

		it('keeps the ten newest subscriptions of a user', async () => {
			const ann = await createUser();
			for (let i = 0; i < 12; i++) await subscribe(ann, endpointOf(`cap-${ann.user.id}-${i}`));

			const endpoints = await endpointsOf(ann);
			expect(endpoints).toHaveLength(10);
			expect(endpoints).not.toContain(endpointOf(`cap-${ann.user.id}-0`));
			expect(endpoints).toContain(endpointOf(`cap-${ann.user.id}-11`));
		});

		it.each([
			['plain http', { endpoint: 'http://push.example.test/x', keys: KEYS }],
			['a loopback address', { endpoint: 'https://127.0.0.1/x', keys: KEYS }],
			['a host without a dot', { endpoint: 'https://localhost/x', keys: KEYS }],
			['no endpoint', { keys: KEYS }],
			['missing keys', { endpoint: 'https://push.example.test/x' }],
			[
				'keys that are not base64url',
				{ endpoint: 'https://push.example.test/x', keys: { p256dh: 'a b', auth: 'x' } }
			]
		])('refuses %s', async (_, body) => {
			const ann = await createUser();
			expect(
				await fails(ann.pb.send('/api/bananasplit/push/subscribe', { method: 'POST', body }))
			).toBe(400);
		});

		it('is for signed-in accounts only', async () => {
			const anonymous = client();
			expect(
				await fails(
					anonymous.send('/api/bananasplit/push/subscribe', {
						method: 'POST',
						body: { endpoint: endpointOf('anon'), keys: KEYS }
					})
				)
			).toBe(401);
		});
	});

	describe('notifying', () => {
		it("tells the other members' devices about a new expense, with their own share, and nobody else", async () => {
			const w = await world();

			await w.addExpense(w.alice);

			expect(received).toHaveLength(1);
			expect(received[0].secret).toBe(SECRET);
			expect(sentTo().sort()).toEqual([w.endpoints.bob, w.endpoints.bobTablet].sort());
			const [message] = received[0].messages;
			expect(message.subscription.keys).toEqual(KEYS);
			expect(message.payload).toMatchObject({
				title: 'Trip to Rome',
				body: 'Alice added Pizza, €24.00 (you owe €12.00)',
				url: expect.stringMatching(new RegExp(`^/groups/${w.group.id}/expenses/[a-z0-9]+/edit$`)),
				lang: 'en-US'
			});
			expect(message.payload.tag).toMatch(/^[a-z0-9]+$/);
		});

		it('leaves out the share for a member who owes nothing', async () => {
			const w = await world();
			await subscribe(w.carol, w.endpoints.carol);

			await w.addExpense(w.alice);

			const carolsMessage = received
				.flatMap((c) => c.messages)
				.find((m) => m.subscription.endpoint === w.endpoints.carol);
			expect(carolsMessage?.payload.body).toBe('Alice added Pizza, €24.00');
		});

		it('says so when an expense is edited or deleted', async () => {
			const w = await world();
			const { id } = await w.addExpense(w.alice);
			received.length = 0;

			await w.alice.pb.send(`${w.expensesUrl}/${id}`, {
				method: 'PUT',
				body: { ...w.expenseBody('Pizza and wine'), amount: 3000 }
			});
			expect(received.flatMap((c) => c.messages)[0].payload.body).toBe(
				'Alice edited Pizza and wine, €30.00 (you owe €15.00)'
			);

			received.length = 0;
			await w.alice.pb.send(`${w.expensesUrl}/${id}`, { method: 'DELETE' });
			const deleted = received.flatMap((c) => c.messages)[0].payload;
			expect(deleted.body).toBe('Alice deleted Pizza and wine');
			expect(deleted.url).toBe(`/groups/${w.group.id}/expenses`);
		});

		it('notifies the other members when someone joins through the invite link, by the name of the participant they took', async () => {
			const w = await world();
			const newcomer = await createUser(undefined, { name: 'Nina' });

			await newcomer.pb.send(`/api/bananasplit/invite/${w.group.invite_key}/join`, {
				method: 'POST',
				body: { participantId: w.guest.id }
			});

			expect(sentTo().sort()).toEqual(
				[w.endpoints.alice, w.endpoints.bob, w.endpoints.bobTablet].sort()
			);
			expect(received[0].messages[0].payload.body).toBe('Gus joined the group');
		});

		it('sends nothing for a group that has no other subscribed member', async () => {
			const solo = await createUser();
			const friend = await createUser();
			const { group, participantOf } = await createGroup(solo, [friend]);
			await subscribe(solo, endpointOf(`solo-${solo.user.id}`));

			await solo.pb.send(`/api/bananasplit/groups/${group.id}/expenses`, {
				method: 'POST',
				body: {
					expenseDate: '2026-09-01',
					title: 'Solo',
					amount: 100,
					paidBy: participantOf[solo.user.id].id,
					paidFor: [{ participant: participantOf[solo.user.id].id, shares: 100 }],
					splitMode: 'EVENLY'
				}
			});

			expect(received).toHaveLength(0);
		});

		it('sends nothing to a member who muted the group, and resumes when they unmute', async () => {
			const w = await world();
			const prefs = await w.bob.pb.collection('user_group_prefs').create({
				user: w.bob.user.id,
				group: w.group.id,
				muted: true
			});

			await w.addExpense(w.alice, 'Muted');
			expect(received).toHaveLength(0);

			await w.bob.pb.collection('user_group_prefs').update(prefs.id, { muted: false });
			await w.addExpense(w.alice, 'Unmuted');
			expect(sentTo()).toContain(w.endpoints.bob);
		});

		it('mutes only the group it was set for', async () => {
			const w = await world();
			const other = await createGroup(w.alice, [w.bob], { name: 'Other' });
			await w.bob.pb.collection('user_group_prefs').create({
				user: w.bob.user.id,
				group: other.group.id,
				muted: true
			});

			await w.addExpense(w.alice);

			expect(sentTo()).toContain(w.endpoints.bob);
		});

		it('does not notify a member who left', async () => {
			const w = await world();
			await w.bob.pb.send(`/api/bananasplit/groups/${w.group.id}/leave`, { method: 'POST' });
			received.length = 0;

			await w.addExpense(w.alice);

			expect(received).toHaveLength(0);
		});

		it('removes a subscription the helper reports gone and keeps one that merely failed', async () => {
			const w = await world();
			answer = (messages) => ({
				status: 200,
				results: messages.map((m) => ({
					status: m.subscription.endpoint === w.endpoints.bob ? 'gone' : 'failed'
				}))
			});

			await w.addExpense(w.alice);

			const stored = await storedEndpoints();
			expect(stored).not.toContain(w.endpoints.bob);
			expect(stored).toContain(w.endpoints.bobTablet);
			expect(await endpointsOf(w.bob)).toEqual([w.endpoints.bobTablet]);
		});

		it('keeps the expense when the helper answers with an error', async () => {
			const w = await world();
			answer = () => ({ status: 500 });

			const created = await w.addExpense(w.alice);

			const expense = await (await adminClient()).collection('expenses').getOne(created.id);
			expect(expense.title).toBe('Pizza');
			expect(await endpointsOf(w.bob)).toHaveLength(2);
		});
	});

	describe('test notifications', () => {
		const sendTest = (user: TestUser, endpoint: string, delayed?: boolean) =>
			user.pb.send('/api/bananasplit/push/test', {
				method: 'POST',
				body: { endpoint, delayed }
			});

		it('sends one to the caller’s own browser now, or asks the helper to wait 30 seconds', async () => {
			const ann = await createUser(undefined, { name: 'Ann' });
			const endpoint = endpointOf(`test-${ann.user.id}`);
			await subscribe(ann, endpoint);

			await sendTest(ann, endpoint);
			await sendTest(ann, endpoint, true);

			expect(received.map((call) => call.delay)).toEqual([undefined, 30]);
			expect(sentTo()).toEqual([endpoint, endpoint]);
			const [now, later] = received.map((call) => call.messages[0].payload);
			expect(now).toMatchObject({
				title: 'Test notification',
				body: 'Notifications work on this device.',
				url: '/account'
			});
			expect(later.body).toBe(
				'Sent 30 seconds after you asked. Notifications work on this device.'
			);
			expect(now.tag).not.toBe(later.tag);
		});

		it('refuses an endpoint the caller has not registered, even someone else’s', async () => {
			const ann = await createUser();
			const ben = await createUser();
			const bens = endpointOf(`test-${ben.user.id}`);
			await subscribe(ben, bens);

			expect(await fails(sendTest(ann, bens))).toBe(404);
			expect(await fails(sendTest(ann, endpointOf('nobody')))).toBe(404);
			expect(received).toHaveLength(0);
		});

		it('says so when the helper fails, and drops a subscription it reports gone', async () => {
			const ann = await createUser();
			const endpoint = endpointOf(`test-gone-${ann.user.id}`);
			await subscribe(ann, endpoint);

			answer = () => ({ status: 500 });
			expect(await fails(sendTest(ann, endpoint))).toBe(502);
			expect(await endpointsOf(ann)).toEqual([endpoint]);

			answer = (messages) => ({ status: 200, results: messages.map(() => ({ status: 'gone' })) });
			await sendTest(ann, endpoint);
			expect(await endpointsOf(ann)).toEqual([]);
		});
	});

	describe('when the helper cannot be reached', () => {
		it('still saves the expense, and quickly', async () => {
			const down = createServer();
			await new Promise<void>((resolve) => down.listen(0, '127.0.0.1', resolve));
			const { port } = down.address() as { port: number };
			await new Promise<void>((resolve) => down.close(() => resolve()));

			await restartPocketBase({
				PUSH_SERVICE_URL: `http://127.0.0.1:${port}`,
				PUSH_SERVICE_SECRET: SECRET,
				VAPID_PUBLIC_KEY
			});
			const w = await world();
			const started = Date.now();

			const created = await w.addExpense(w.alice);

			expect(Date.now() - started).toBeLessThan(5000);
			const expense = await (await adminClient()).collection('expenses').getOne(created.id);
			expect(expense.title).toBe('Pizza');
		});
	});
});
