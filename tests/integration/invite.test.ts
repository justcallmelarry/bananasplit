/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { addGuest, createGroup } from './fixtures.js';
import { adminClient, client, createUser, setRateLimitBypass } from './harness.js';

type Failure = { status: number; data: Record<string, { code: string }> };

async function fails(promise: Promise<unknown>): Promise<Failure> {
	try {
		await promise;
	} catch (err) {
		if (!(err instanceof ClientResponseError)) throw err;
		return { status: err.status, data: err.response.data ?? {} };
	}
	throw new Error('expected the request to fail');
}

const codes = (f: Failure) =>
	Object.fromEntries(Object.entries(f.data).map(([k, v]) => [k, v.code]));

type User = Awaited<ReturnType<typeof createUser>>;

const preview = (user: User | { pb: ReturnType<typeof client> }, code: string) =>
	user.pb.send<Record<string, unknown>>(`/api/bananasplit/invite/${code}`, { method: 'GET' });

const join = (user: User, code: string, body: Record<string, unknown>) =>
	user.pb.send<{ groupId: string; participantId: string; alreadyMember: boolean }>(
		`/api/bananasplit/invite/${code}/join`,
		{ method: 'POST', body }
	);

/** A group owned by Olive with guests Gus and Ann. */
async function setup() {
	const owner = await createUser(undefined, { name: 'Olive' });
	const { group } = await createGroup(owner);
	const gus = await addGuest(group, 'Gus');
	const ann = await addGuest(group, 'Ann');
	return { owner, group, code: group.invite_key as string, gus, ann };
}

async function reload(group: RecordModel) {
	return (await adminClient()).collection('groups').getOne(group.id);
}

describe('GET /api/bananasplit/invite/{code}', () => {
	it('shows a non-member only the group name and the participants they could claim', async () => {
		const { code } = await setup();
		const visitor = await createUser();
		expect(await preview(visitor, code)).toEqual({
			groupName: 'Test group',
			alreadyMember: false,
			unclaimedParticipants: [
				{ id: expect.any(String), name: 'Ann' },
				{ id: expect.any(String), name: 'Gus' }
			],
			canAddParticipant: true
		});
	});

	it('gives members the group id', async () => {
		const { owner, group, code } = await setup();
		expect(await preview(owner, code)).toEqual({
			groupName: 'Test group',
			alreadyMember: true,
			groupId: group.id
		});
	});

	it('rejects anonymous (401) and unverified (403) callers', async () => {
		const { code } = await setup();
		expect((await fails(preview({ pb: client() }, code))).status).toBe(401);
		const unverified = await createUser(undefined, { verified: false });
		expect((await fails(preview(unverified, code))).status).toBe(403);
	});

	it('answers unknown and malformed codes with the same 404', async () => {
		const visitor = await createUser();
		for (const code of ['a'.repeat(32), 'short', 'A'.repeat(32), "x' OR '1'='1"]) {
			const failure = await fails(preview(visitor, encodeURIComponent(code)));
			expect(failure.status).toBe(404);
		}
	});

	it('answers 410 for a group scheduled for deletion', async () => {
		const { group, code } = await setup();
		await (
			await adminClient()
		)
			.collection('groups')
			.update(group.id, { delete_at: '2030-01-01 00:00:00.000Z' });
		const visitor = await createUser();
		expect((await fails(preview(visitor, code))).status).toBe(410);
		expect((await fails(join(visitor, code, { newParticipantName: 'Vic' }))).status).toBe(410);
	});
});

describe('POST /api/bananasplit/invite/{code}/join', () => {
	it('claims a guest: the user becomes a member linked to that participant', async () => {
		const { group, code, gus } = await setup();
		const visitor = await createUser();
		expect(await join(visitor, code, { participantId: gus.id })).toEqual({
			groupId: group.id,
			participantId: gus.id,
			alreadyMember: false
		});
		expect((await reload(group)).members).toContain(visitor.user.id);
		expect((await visitor.pb.collection('participants').getOne(gus.id)).user).toBe(visitor.user.id);
		// Now a member, the normal rules let them read the group.
		expect((await visitor.pb.collection('groups').getOne(group.id)).id).toBe(group.id);
	});

	it('adds a new participant with a trimmed name', async () => {
		const { group, code } = await setup();
		const visitor = await createUser();
		const { participantId } = await join(visitor, code, { newParticipantName: '  Vic ' });
		const participant = await visitor.pb.collection('participants').getOne(participantId);
		expect(participant).toMatchObject({ name: 'Vic', user: visitor.user.id, group: group.id });
	});

	it('is idempotent: joining again returns the same participant', async () => {
		const { group, code, gus } = await setup();
		const visitor = await createUser();
		await join(visitor, code, { participantId: gus.id });
		expect(await join(visitor, code, { newParticipantName: 'Someone else' })).toEqual({
			groupId: group.id,
			participantId: gus.id,
			alreadyMember: true
		});
		const members = (await reload(group)).members as string[];
		expect(members.filter((m) => m === visitor.user.id)).toHaveLength(1);
	});

	it('refuses a participant someone already claimed (409)', async () => {
		const { code, gus } = await setup();
		await join(await createUser(), code, { participantId: gus.id });
		const late = await createUser();
		expect((await fails(join(late, code, { participantId: gus.id }))).status).toBe(409);
	});

	it('lets only one of two simultaneous claims win', async () => {
		const { group, code, ann } = await setup();
		const [a, b] = await Promise.all([createUser(), createUser()]);
		const results = await Promise.allSettled([
			join(a, code, { participantId: ann.id }),
			join(b, code, { participantId: ann.id })
		]);
		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
		const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
		expect((rejected.reason as ClientResponseError).status).toBe(409);
		const members = (await reload(group)).members as string[];
		expect([a.user.id, b.user.id].filter((id) => members.includes(id))).toHaveLength(1);
	});

	it('does not claim a participant of another group (404)', async () => {
		const { code } = await setup();
		const other = await setup();
		const visitor = await createUser();
		const failure = await fails(join(visitor, code, { participantId: other.gus.id }));
		expect(failure.status).toBe(404);
	});

	it('rejects a name already in the group, case-insensitively (400)', async () => {
		const { code } = await setup();
		const visitor = await createUser();
		for (const name of ['gus', 'OLIVE']) {
			const failure = await fails(join(visitor, code, { newParticipantName: name }));
			expect(failure.status).toBe(400);
			expect(codes(failure)).toEqual({ newParticipantName: 'duplicateParticipantName' });
		}
	});

	it('reports invalid bodies with the schema keys', async () => {
		const { code } = await setup();
		const visitor = await createUser();
		expect(codes(await fails(join(visitor, code, {})))).toEqual({ '': 'chooseParticipant' });
		expect(codes(await fails(join(visitor, code, { newParticipantName: '🦄' })))).toEqual({
			newParticipantName: 'min2'
		});
	});

	it('refuses new participants once a group has 100', async () => {
		const { group, code } = await setup();
		for (let i = 0; i < 97; i++) await addGuest(group, `Guest ${i}`);
		const visitor = await createUser();
		expect(await preview(visitor, code)).toMatchObject({ canAddParticipant: false });
		expect(codes(await fails(join(visitor, code, { newParticipantName: 'Vic' })))).toEqual({
			newParticipantName: 'groupFull'
		});
	});

	it('lets a former member whose participant stayed linked rejoin as it', async () => {
		const { group, code, gus } = await setup();
		const visitor = await createUser();
		await join(visitor, code, { participantId: gus.id });
		const admin = await adminClient();
		await admin.collection('groups').update(group.id, { 'members-': visitor.user.id });
		expect(await join(visitor, code, { newParticipantName: 'Ignored' })).toEqual({
			groupId: group.id,
			participantId: gus.id,
			alreadyMember: false
		});
	});

	it('joins without a participant, leaving every participant as it was', async () => {
		const { group, code, owner } = await setup();
		const admin = await adminClient();
		const filter = `group = "${group.id}"`;
		const before = await admin.collection('participants').getFullList({ filter, sort: 'id' });
		const visitor = await createUser(undefined, { name: 'Api bot' });
		expect(await join(visitor, code, { noParticipant: true })).toEqual({
			groupId: group.id,
			participantId: null,
			alreadyMember: false
		});
		expect((await reload(group)).members).toEqual([owner.user.id, visitor.user.id]);
		expect(await admin.collection('participants').getFullList({ filter, sort: 'id' })).toEqual(
			before
		);
		const joined = await admin
			.collection('activities')
			.getFirstListItem(`group = "${group.id}" && activity_type = "MEMBER_JOINED"`);
		expect(joined).toMatchObject({ participant: '', actor_name: 'Api bot' });
		// A member like any other: the normal rules let them read the group.
		expect((await visitor.pb.collection('groups').getOne(group.id)).id).toBe(group.id);
	});

	it('joins without a participant even when the group has 100', async () => {
		const { group, code } = await setup();
		for (let i = 0; i < 97; i++) await addGuest(group, `Guest ${i}`);
		const visitor = await createUser();
		expect(await join(visitor, code, { noParticipant: true })).toMatchObject({
			participantId: null
		});
	});

	it('refuses noParticipant together with a choice', async () => {
		const { code, gus } = await setup();
		const visitor = await createUser();
		const failure = await fails(
			join(visitor, code, { noParticipant: true, participantId: gus.id })
		);
		expect(codes(failure)).toEqual({ '': 'chooseParticipant' });
	});

	describe('a member without a linked participant', () => {
		async function unlinked() {
			const ctx = await setup();
			const member = await createUser();
			await join(member, ctx.code, { participantId: ctx.gus.id });
			const admin = await adminClient();
			await admin.collection('participants').update(ctx.gus.id, { user: '' });
			return { ...ctx, member, admin };
		}

		it('is told alreadyMember with no participant when it sends no choice', async () => {
			const { group, code, member } = await unlinked();
			expect(await join(member, code, {})).toEqual({
				groupId: group.id,
				participantId: null,
				alreadyMember: true
			});
		});

		it('is told alreadyMember when it asks again for no participant', async () => {
			const { group, code, member } = await unlinked();
			expect(await join(member, code, { noParticipant: true })).toEqual({
				groupId: group.id,
				participantId: null,
				alreadyMember: true
			});
		});

		it('links a guest without changing the member list', async () => {
			const { group, code, member, gus, ann } = await unlinked();
			const before = (await reload(group)).members;
			expect(await join(member, code, { participantId: ann.id })).toEqual({
				groupId: group.id,
				participantId: ann.id,
				alreadyMember: true
			});
			expect((await reload(group)).members).toEqual(before);
			expect((await member.pb.collection('participants').getOne(ann.id)).user).toBe(member.user.id);
			expect((await member.pb.collection('participants').getOne(gus.id)).user).toBe('');
		});

		it('creates a new participant for the member', async () => {
			const { code, member } = await unlinked();
			const { participantId } = await join(member, code, { newParticipantName: 'Mia' });
			expect(await member.pb.collection('participants').getOne(participantId)).toMatchObject({
				name: 'Mia',
				user: member.user.id
			});
		});

		it('refuses a participant someone else already claimed (409)', async () => {
			const { code, member, owner, group } = await unlinked();
			const admin = await adminClient();
			const taken = (
				await admin.collection('participants').getFullList({ filter: `group = "${group.id}"` })
			).find((p) => p.user === owner.user.id);
			expect(taken).toBeDefined();
			expect((await fails(join(member, code, { participantId: taken!.id }))).status).toBe(409);
		});
	});

	it('rejects anonymous, unverified and unknown codes', async () => {
		const { code } = await setup();
		const anonymous = client().send(`/api/bananasplit/invite/${code}/join`, {
			method: 'POST',
			body: { newParticipantName: 'Vic' }
		});
		expect((await fails(anonymous)).status).toBe(401);
		const unverified = await createUser(undefined, { verified: false });
		expect((await fails(join(unverified, code, { newParticipantName: 'Vic' }))).status).toBe(403);
		const visitor = await createUser();
		const unknown = await fails(join(visitor, 'b'.repeat(32), { newParticipantName: 'Vic' }));
		expect(unknown.status).toBe(404);
	});
});

describe('invite rate limit', () => {
	it('allows 30 invite requests a minute per IP', async () => {
		const { code } = await setup();
		const visitor = await createUser();
		await setRateLimitBypass(false);
		try {
			const statuses: number[] = [];
			for (let i = 0; i < 31; i++) {
				statuses.push(
					await preview(visitor, code).then(
						() => 200,
						(err: ClientResponseError) => err.status
					)
				);
			}
			expect(statuses.slice(0, 30).every((s) => s === 200)).toBe(true);
			expect(statuses[30]).toBe(429);
		} finally {
			await setRateLimitBypass(true);
		}
	});
});
