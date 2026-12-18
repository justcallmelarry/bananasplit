/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import PocketBase, { ClientResponseError, type RecordModel } from 'pocketbase';
import { beforeAll, describe, expect, it } from 'vitest';
import {
	ACTORS,
	buildAlpha,
	buildBeta,
	createCast,
	newDocumentForm,
	type Actor,
	type Cast,
	type Who,
	type World
} from './permissions-world.js';
import { adminClient, createUser, pbUrl, restartPocketBase, uniqueEmail } from './harness.js';

/*
 * PERMISSION MATRIX
 *
 * Bananasplit has no per-request secret apart from the session: everything a person may see or do
 * follows from being a verified member of a group. This file pins that down for every collection
 * and every custom route. The test names are the matrix; a failing name says which cell broke.
 *
 * Actors, relative to the group "Alpha" (a second group, "Beta", belongs to the outsider):
 *   owner       owns Alpha
 *   member      a plain member of Alpha
 *   former      was a member and left through the route
 *   outsider    verified, owns Beta, not in Alpha
 *   unverified  added to Alpha, but never confirmed their email
 *   anonymous   no session
 *   (superuser  only where stated; it is not a `users` record)
 *
 * COLLECTIONS            read (list, view)          create                 update          delete
 *   groups               owner, member              any verified user      owner (name,    nobody
 *                                                   (own group only)       info, currency; hidden
 *                                                                          categories, pairwise
 *                                                                          debts: routes only)
 *   participants         owner, member              nobody (routes only)   nobody          nobody
 *   categories           any signed-in account      nobody                 nobody          nobody
 *   expenses             owner, member              nobody (routes only)   nobody          nobody
 *   expense_paid_for     owner, member              nobody                 nobody          nobody
 *   recurring_series     owner, member              nobody                 nobody          nobody
 *   activities           owner, member              nobody                 nobody          nobody
 *   tombstones           nobody (superuser only)    nobody                 nobody          nobody
 *   rate_cache           nobody (superuser only)    nobody                 nobody          nobody
 *   invite_mails         nobody (superuser only)    nobody                 nobody          nobody
 *   push_subscriptions   nobody (superuser only)    nobody (routes only)   nobody          nobody
 *   expense_documents    owner, member              owner, member          nobody          owner, member
 *                                                   (unattached only)                      (unattached only)
 *   user_group_prefs     their own row, while       own row, own groups    own row         own row
 *                        still a member
 *   users                the account itself         anyone (sign-up)       the account     nobody (DELETE
 *                                                                          itself          /account route)
 * "owner, member" always means verified accounts: `unverified` is denied everywhere it says so.
 *
 * ROUTES: see ROUTES below. Defaults: anonymous 401, unverified 403, anyone not in the group 404
 * (a group that exists is not told apart from one that does not), the change feed answers a former
 * member 403, owner-only routes answer a plain member 403.
 *
 * The meta-tests at the end fail when a route in hooks/*.pb.js or a collection in the database has
 * no row here.
 */

type Expectation = 'ok' | number | (number | 'ok')[];

/** What a rejected collection request may look like: a rule says no (400, 403 or 404). */
const DENIED: number[] = [400, 401, 403, 404];

async function outcome(promise: Promise<unknown>): Promise<'ok' | number> {
	try {
		await promise;
		return 'ok';
	} catch (err) {
		if (err instanceof ClientResponseError) return err.status;
		throw err;
	}
}

function expectOutcome(actual: 'ok' | number, wanted: Expectation, what: string) {
	if (wanted === 'ok') expect(actual, what).toBe('ok');
	else if (Array.isArray(wanted)) expect(wanted, what).toContain(actual);
	else expect(actual, what).toBe(wanted);
}

let cast: Cast;
let A: World;
let B: World;
let categoryIds: string[];

beforeAll(async () => {
	await restartPocketBase({
		ENABLE_GROUP_DELETION: '1',
		PUSH_SERVICE_URL: 'http://127.0.0.1:1',
		PUSH_SERVICE_SECRET: 'matrix-secret',
		VAPID_PUBLIC_KEY: 'matrix-public-key'
	});
	cast = await createCast();
	[A, B] = await Promise.all([buildAlpha(cast), buildBeta(cast)]);
	const admin = await adminClient();
	categoryIds = (await admin.collection('categories').getFullList()).map((c) => c.id);
});

const me = (who: Who) => who.user?.id ?? 'nobody0000000000';
const sorted = (ids: string[]) => [...ids].sort();

// ---------------------------------------------------------------------------------------------
// Collections: who can read what
// ---------------------------------------------------------------------------------------------

type ReadSpec = {
	name: string;
	universe: () => string[];
	visible: (actor: Actor) => string[];
};

const alphaOrBeta = (actor: Actor): 'A' | 'B' | null =>
	actor === 'owner' || actor === 'member' ? 'A' : actor === 'outsider' ? 'B' : null;

function byGroup(name: string, rows: (w: World) => string[]): ReadSpec {
	return {
		name,
		universe: () => [...rows(A), ...rows(B)],
		visible: (actor) => {
			const scope = alphaOrBeta(actor);
			return scope === 'A' ? rows(A) : scope === 'B' ? rows(B) : [];
		}
	};
}

const READS: ReadSpec[] = [
	byGroup('groups', (w) => [w.group.id]),
	byGroup('participants', (w) => w.participants.map((p) => p.id)),
	byGroup('expenses', (w) => [w.expense.id]),
	byGroup('expense_paid_for', (w) => w.paidFor.map((r) => r.id)),
	byGroup('recurring_series', (w) => [w.series.id]),
	byGroup('activities', (w) => [w.activity.id]),
	byGroup('expense_documents', (w) => [w.looseDoc.id, w.attachedDoc.id]),
	{
		name: 'categories',
		universe: () => categoryIds,
		visible: (actor) => (actor === 'anonymous' ? [] : categoryIds)
	},
	{
		name: 'tombstones',
		universe: () => [A.tombstone.id, B.tombstone.id],
		visible: () => []
	},
	{
		name: 'rate_cache',
		universe: () => [A.rateCache.id, B.rateCache.id],
		visible: () => []
	},
	{
		name: 'invite_mails',
		universe: () => [A.inviteMail.id, B.inviteMail.id],
		visible: () => []
	},
	{
		name: 'push_subscriptions',
		universe: () => [A.pushSubscription.id, B.pushSubscription.id],
		visible: () => []
	},
	{
		name: 'user_group_prefs',
		universe: () => [...Object.values(A.prefs), ...Object.values(B.prefs)].map((r) => r.id),
		visible: (actor) => {
			if (actor === 'owner') return [A.prefs.owner!.id];
			if (actor === 'member') return [A.prefs.member!.id];
			if (actor === 'outsider') return [B.prefs.owner!.id];
			return [];
		}
	},
	{
		name: 'users',
		universe: () => ACTORS.flatMap((a) => (cast[a].user ? [cast[a].user!.id] : [])),
		visible: (actor) => (cast[actor].user ? [cast[actor].user!.id] : [])
	}
];

describe.each(READS)('read: $name', (spec) => {
	it.each(ACTORS)('list and view as %s show exactly the rows it may see', async (actor) => {
		const who = cast[actor];
		const universe = new Set(spec.universe());
		const wanted = new Set(spec.visible(actor));

		let listed: string[] = [];
		const list = await outcome(
			who.pb
				.collection(spec.name)
				.getFullList()
				.then((rows) => {
					listed = rows.map((r) => r.id);
				})
		);
		if (list !== 'ok') expect([401, 403], 'a list that fails is a flat refusal').toContain(list);
		expect(sorted(listed.filter((id) => universe.has(id)))).toEqual(sorted([...wanted]));

		for (const id of universe) {
			const view = await outcome(who.pb.collection(spec.name).getOne(id));
			expectOutcome(view, wanted.has(id) ? 'ok' : [401, 403, 404], `view ${spec.name}/${id}`);
		}
	});
});

describe('read: details', () => {
	it('tombstones answer 403 to everyone but a superuser, members included', async () => {
		for (const actor of ACTORS) {
			const status = await outcome(cast[actor].pb.collection('tombstones').getFullList());
			expect(status, actor).toBe(403);
		}
		const admin = await adminClient();
		expect((await admin.collection('tombstones').getFullList()).length).toBeGreaterThan(0);
	});

	it('never sends the hidden replay hashes of an expense', async () => {
		const rows = await cast.member.pb
			.collection('expenses')
			.getFullList({ filter: `group = "${A.group.id}"` });
		expect(rows.length).toBeGreaterThan(0);
		for (const row of rows) {
			expect(row).not.toHaveProperty('create_hash');
			expect(row).not.toHaveProperty('write_hash');
		}
	});

	it('does not expose other accounts through expand', async () => {
		for (const actor of ['owner', 'member'] as const) {
			const self = cast[actor].user!.id;
			const expanded = async (collection: string, field: string) =>
				(await cast[actor].pb.collection(collection).getFullList({ expand: field })).flatMap(
					(row) => {
						const value = row.expand?.[field];
						return Array.isArray(value) ? value : value ? [value] : [];
					}
				) as RecordModel[];

			// An expanded relation obeys the target's own rule, so only the caller's own account shows.
			for (const [collection, field] of [
				['groups', 'members'],
				['groups', 'owner'],
				['participants', 'user'],
				['activities', 'user']
			]) {
				const users = await expanded(collection, field);
				expect(
					users.filter((u) => u.id !== self),
					`${actor}: ${collection}.${field}`
				).toEqual([]);
			}
		}
	});

	it('shows an account only to itself, with a filter or without', async () => {
		const target = cast.owner.user!;
		for (const actor of ['member', 'former', 'outsider', 'unverified', 'anonymous'] as const) {
			const pb = cast[actor].pb;
			const byEmail = await outcome(
				pb.collection('users').getFullList({ filter: `email = "${target.email}"` })
			);
			expect(byEmail === 'ok' || byEmail === 403, actor).toBe(true);
			const listed = await pb
				.collection('users')
				.getFullList({ filter: `email ~ "@"` })
				.catch(() => []);
			expect(listed.map((u) => u.id).filter((id) => id === target.id)).toEqual([]);
			expect(await outcome(pb.collection('users').getOne(target.id))).toBe(404);
		}
		const own = await cast.owner.pb.collection('users').getOne(target.id);
		expect(own.email).toBe(target.email);
	});
});

// ---------------------------------------------------------------------------------------------
// Collections: who can write what
// ---------------------------------------------------------------------------------------------

type WriteCase = {
	collection: string;
	op: 'create' | 'update' | 'delete';
	/** Actors that may do it; everyone else must be refused, and nothing may change. */
	allow: Actor[];
	run: (who: Who, w: World) => Promise<unknown>;
	/** Updates and deletes: the record that must be left as it was. */
	target?: (who: Who, w: World) => { collection: string; id: string };
	/** The allowed actors need their own copy of the world (the call changes or removes it). */
	fresh?: boolean;
};

const col = (who: Who, name: string) => who.pb.collection(name);
const VERIFIED: Actor[] = ['owner', 'member', 'former', 'outsider'];
const MEMBERS: Actor[] = ['owner', 'member'];
const NOBODY: Actor[] = [];

const ownPrefs = (who: Who, w: World) =>
	w.prefs[who.actor as 'owner' | 'member' | 'former' | 'unverified'] ?? w.prefs.member!;

const expenseRow = (who: Who, w: World) => ({
	group: w.group.id,
	expense_date: '2026-09-01',
	title: 'Direct write',
	amount: 100,
	paid_by: w.participantOf.owner!.id,
	split_mode: 'EVENLY',
	recurrence_rule: 'NONE',
	rev: 1,
	created_by: me(who)
});

const WRITES: WriteCase[] = [
	{
		collection: 'groups',
		op: 'create',
		allow: VERIFIED,
		run: (who) =>
			col(who, 'groups').create({
				name: 'Gamma',
				currency: '€',
				owner: me(who),
				members: [me(who)]
			})
	},
	{
		collection: 'groups',
		op: 'update',
		allow: ['owner'],
		fresh: true,
		target: (_, w) => ({ collection: 'groups', id: w.group.id }),
		run: (who, w) => col(who, 'groups').update(w.group.id, { name: 'Renamed' })
	},
	{
		collection: 'groups',
		op: 'delete',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'groups', id: w.group.id }),
		run: (who, w) => col(who, 'groups').delete(w.group.id)
	},

	{
		collection: 'participants',
		op: 'create',
		allow: NOBODY,
		run: (who, w) => col(who, 'participants').create({ group: w.group.id, name: 'Intruder' })
	},
	{
		collection: 'participants',
		op: 'update',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'participants', id: w.gus.id }),
		run: (who, w) => col(who, 'participants').update(w.gus.id, { name: 'Hijacked' })
	},
	{
		collection: 'participants',
		op: 'delete',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'participants', id: w.gus.id }),
		run: (who, w) => col(who, 'participants').delete(w.gus.id)
	},

	{
		collection: 'categories',
		op: 'create',
		allow: NOBODY,
		run: (who) =>
			col(who, 'categories').create({ key: 'x.y', grouping: 'X', name: 'Y', sort_order: 99 })
	},
	{
		collection: 'categories',
		op: 'update',
		allow: NOBODY,
		target: () => ({ collection: 'categories', id: categoryIds[0] }),
		run: (who) => col(who, 'categories').update(categoryIds[0], { name: 'Renamed' })
	},
	{
		collection: 'categories',
		op: 'delete',
		allow: NOBODY,
		target: () => ({ collection: 'categories', id: categoryIds[0] }),
		run: (who) => col(who, 'categories').delete(categoryIds[0])
	},

	{
		collection: 'expenses',
		op: 'create',
		allow: NOBODY,
		run: (who, w) => col(who, 'expenses').create(expenseRow(who, w))
	},
	{
		collection: 'expenses',
		op: 'update',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'expenses', id: w.expense.id }),
		run: (who, w) =>
			col(who, 'expenses').update(w.expense.id, { title: 'Hacked', external_id: 'planted' })
	},
	{
		collection: 'expenses',
		op: 'delete',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'expenses', id: w.expense.id }),
		run: (who, w) => col(who, 'expenses').delete(w.expense.id)
	},

	{
		collection: 'expense_paid_for',
		op: 'create',
		allow: NOBODY,
		run: (who, w) =>
			col(who, 'expense_paid_for').create({
				expense: w.expense.id,
				participant: w.gus.id,
				shares: 100,
				amount: 0
			})
	},
	{
		collection: 'expense_paid_for',
		op: 'update',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'expense_paid_for', id: w.paidFor[0].id }),
		run: (who, w) => col(who, 'expense_paid_for').update(w.paidFor[0].id, { amount: 1 })
	},
	{
		collection: 'expense_paid_for',
		op: 'delete',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'expense_paid_for', id: w.paidFor[0].id }),
		run: (who, w) => col(who, 'expense_paid_for').delete(w.paidFor[0].id)
	},

	{
		collection: 'recurring_series',
		op: 'create',
		allow: NOBODY,
		run: (who, w) =>
			col(who, 'recurring_series').create({
				group: w.group.id,
				rule: 'MONTHLY',
				anchor_day: 1,
				next_date: '2026-10-01',
				status: 'active',
				occurrences: 0,
				rev: 1
			})
	},
	{
		collection: 'recurring_series',
		op: 'update',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'recurring_series', id: w.series.id }),
		run: (who, w) => col(who, 'recurring_series').update(w.series.id, { status: 'paused' })
	},
	{
		collection: 'recurring_series',
		op: 'delete',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'recurring_series', id: w.series.id }),
		run: (who, w) => col(who, 'recurring_series').delete(w.series.id)
	},

	{
		collection: 'activities',
		op: 'create',
		allow: NOBODY,
		run: (who, w) =>
			col(who, 'activities').create({
				group: w.group.id,
				user: me(who),
				activity_type: 'CREATE_EXPENSE'
			})
	},
	{
		collection: 'activities',
		op: 'update',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'activities', id: w.activity.id }),
		run: (who, w) => col(who, 'activities').update(w.activity.id, { data: 'rewritten' })
	},
	{
		collection: 'activities',
		op: 'delete',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'activities', id: w.activity.id }),
		run: (who, w) => col(who, 'activities').delete(w.activity.id)
	},

	{
		collection: 'rate_cache',
		op: 'create',
		allow: NOBODY,
		run: (who) =>
			col(who, 'rate_cache').create({ key: '2026-01-01|USD|EUR', body: '[]', fetched_at: 1 })
	},
	{
		collection: 'rate_cache',
		op: 'update',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'rate_cache', id: w.rateCache.id }),
		run: (who, w) => col(who, 'rate_cache').update(w.rateCache.id, { body: '[1]' })
	},
	{
		collection: 'rate_cache',
		op: 'delete',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'rate_cache', id: w.rateCache.id }),
		run: (who, w) => col(who, 'rate_cache').delete(w.rateCache.id)
	},

	{
		collection: 'invite_mails',
		op: 'create',
		allow: NOBODY,
		run: (who, w) =>
			col(who, 'invite_mails').create({
				group: w.group.id,
				user: w.group.owner,
				email_hash: 'x'.repeat(64)
			})
	},
	{
		collection: 'invite_mails',
		op: 'update',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'invite_mails', id: w.inviteMail.id }),
		run: (who, w) => col(who, 'invite_mails').update(w.inviteMail.id, { email_hash: 'y' })
	},
	{
		collection: 'invite_mails',
		op: 'delete',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'invite_mails', id: w.inviteMail.id }),
		run: (who, w) => col(who, 'invite_mails').delete(w.inviteMail.id)
	},

	{
		collection: 'push_subscriptions',
		op: 'create',
		allow: NOBODY,
		run: (who, w) =>
			col(who, 'push_subscriptions').create({
				user: w.group.owner,
				endpoint: 'https://push.example.test/matrix-create',
				p256dh: 'k',
				auth: 'a'
			})
	},
	{
		collection: 'push_subscriptions',
		op: 'update',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'push_subscriptions', id: w.pushSubscription.id }),
		run: (who, w) => col(who, 'push_subscriptions').update(w.pushSubscription.id, { label: 'y' })
	},
	{
		collection: 'push_subscriptions',
		op: 'delete',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'push_subscriptions', id: w.pushSubscription.id }),
		run: (who, w) => col(who, 'push_subscriptions').delete(w.pushSubscription.id)
	},

	{
		collection: 'tombstones',
		op: 'create',
		allow: NOBODY,
		run: (who, w) =>
			col(who, 'tombstones').create({
				collection: 'expenses',
				record_id: 'abcdefghij12345',
				group: w.group.id,
				deleted_at: '2026-01-01 00:00:00.000Z'
			})
	},
	{
		collection: 'tombstones',
		op: 'update',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'tombstones', id: w.tombstone.id }),
		run: (who, w) => col(who, 'tombstones').update(w.tombstone.id, { rev: 99 })
	},
	{
		collection: 'tombstones',
		op: 'delete',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'tombstones', id: w.tombstone.id }),
		run: (who, w) => col(who, 'tombstones').delete(w.tombstone.id)
	},

	{
		collection: 'expense_documents',
		op: 'create',
		allow: MEMBERS,
		run: (who, w) => col(who, 'expense_documents').create(newDocumentForm(w.group.id))
	},
	{
		collection: 'expense_documents',
		op: 'update',
		allow: NOBODY,
		target: (_, w) => ({ collection: 'expense_documents', id: w.looseDoc.id }),
		run: (who, w) => col(who, 'expense_documents').update(w.looseDoc.id, { width: 2 })
	},
	{
		collection: 'expense_documents',
		op: 'delete',
		allow: MEMBERS,
		fresh: true,
		target: (_, w) => ({ collection: 'expense_documents', id: w.looseDoc.id }),
		run: (who, w) => col(who, 'expense_documents').delete(w.looseDoc.id)
	},

	{
		collection: 'user_group_prefs',
		op: 'create',
		allow: MEMBERS,
		fresh: true,
		run: async (who, w) => {
			// The allowed actors already have a row (unique per user and group); clear it first. The
			// others are refused either way, and must not change the row count by the setup itself.
			const existing = w.prefs[who.actor as 'owner' | 'member'];
			if (existing && MEMBERS.includes(who.actor)) {
				const admin = await adminClient();
				await admin.collection('user_group_prefs').delete(existing.id);
			}
			return col(who, 'user_group_prefs').create({
				user: me(who),
				group: w.group.id,
				favorite: false
			});
		}
	},
	{
		collection: 'user_group_prefs',
		op: 'update',
		allow: MEMBERS,
		fresh: true,
		target: (who, w) => ({ collection: 'user_group_prefs', id: ownPrefs(who, w).id }),
		run: (who, w) => col(who, 'user_group_prefs').update(ownPrefs(who, w).id, { favorite: false })
	},
	{
		collection: 'user_group_prefs',
		op: 'delete',
		allow: MEMBERS,
		fresh: true,
		target: (who, w) => ({ collection: 'user_group_prefs', id: ownPrefs(who, w).id }),
		run: (who, w) => col(who, 'user_group_prefs').delete(ownPrefs(who, w).id)
	},

	{
		collection: 'users (sign-up)',
		op: 'create',
		allow: [...ACTORS],
		run: (who) => {
			const email = uniqueEmail('signup');
			return col(who, 'users').create({
				email,
				password: 'sign-up-password-1',
				passwordConfirm: 'sign-up-password-1',
				name: 'New person'
			});
		}
	},
	{
		collection: "users (someone else's account)",
		op: 'update',
		allow: NOBODY,
		target: () => ({ collection: 'users', id: cast.member.user!.id }),
		run: (who) =>
			who.actor === 'member'
				? Promise.reject(new ClientResponseError({ status: 404 }))
				: col(who, 'users').update(cast.member.user!.id, { name: 'Taken over' })
	},
	{
		collection: 'users (own account)',
		op: 'update',
		allow: ['owner', 'member', 'former', 'outsider', 'unverified'],
		run: (who) => col(who, 'users').update(me(who), { name: `Perm ${who.actor}` })
	}
];

const freshAlpha = () => buildAlpha(cast);

describe('write matrix', () => {
	for (const spec of WRITES) {
		describe(`${spec.collection} ${spec.op}`, () => {
			it.each(ACTORS)('%s', async (actor) => {
				const who = cast[actor];
				const allowed = spec.allow.includes(actor);
				const w = allowed && spec.fresh ? await freshAlpha() : A;
				const admin = await adminClient();
				const baseline = spec.target
					? await admin
							.collection(spec.target(who, w).collection)
							.getOne(spec.target(who, w).id)
							.catch(() => null)
					: null;
				const count = async () =>
					(await admin.collection(spec.collection.split(' ')[0]).getList(1, 1)).totalItems;
				const before = spec.op === 'create' ? await count() : 0;

				const result = await outcome(spec.run(who, w));

				if (allowed) {
					expectOutcome(result, 'ok', `${actor} should be allowed`);
					return;
				}
				expectOutcome(result, DENIED, `${actor} should be refused`);
				if (spec.op === 'create') expect(await count(), 'nothing was created').toBe(before);
				if (spec.target && baseline) {
					const now = await admin
						.collection(spec.target(who, w).collection)
						.getOne(spec.target(who, w).id)
						.catch(() => null);
					expect(now, 'the record is untouched').toEqual(baseline);
				}
			});
		});
	}

	it('users: nobody can delete an account through the collection API, not even their own', async () => {
		const victim = await createUser(undefined, { name: 'Doomed account' });
		for (const actor of ACTORS) {
			const status = await outcome(cast[actor].pb.collection('users').delete(victim.user.id));
			expectOutcome(status, DENIED, `${actor} deleting someone else`);
		}
		expectOutcome(
			await outcome(victim.pb.collection('users').delete(victim.user.id)),
			DENIED,
			'deleting their own account'
		);
		const admin = await adminClient();
		expect(await admin.collection('users').getOne(victim.user.id)).toBeTruthy();
	});
});

// ---------------------------------------------------------------------------------------------
// Attacks on the collection API
// ---------------------------------------------------------------------------------------------

describe('attacks on the collection API', () => {
	it('a client cannot rewrite members, owner, invite key, deletion date, hidden categories, pairwise debts or rev of a group', async () => {
		const w = await freshAlpha();
		const admin = await adminClient();
		const before = await admin.collection('groups').getOne(w.group.id);
		const category = await admin.collection('categories').getFirstListItem('');
		const attacks: Record<string, unknown>[] = [
			{ hidden_categories: [category.id] },
			{ pairwise_debts: true },
			{ members: [cast.owner.user!.id, cast.outsider.user!.id] },
			{ 'members+': cast.outsider.user!.id },
			{ 'members-': cast.member.user!.id },
			{ owner: cast.outsider.user!.id },
			{ invite_key: 'a'.repeat(32) },
			{ delete_at: '2030-01-01 00:00:00.000Z' },
			{ rev: 99 }
		];
		for (const actor of ['owner', 'member', 'outsider'] as const) {
			for (const attack of attacks) {
				const status = await outcome(
					cast[actor].pb.collection('groups').update(w.group.id, { name: 'Same', ...attack })
				);
				expectOutcome(status, DENIED, `${actor} ${JSON.stringify(attack)}`);
			}
		}
		const after = await admin.collection('groups').getOne(w.group.id);
		expect(after).toEqual(before);
	});

	it('an outsider cannot add themselves to a group, or create one that already has members', async () => {
		const outsider = cast.outsider;
		const mallory = outsider.user!.id;
		const adding = await outcome(
			outsider.pb.collection('groups').update(A.group.id, { 'members+': mallory })
		);
		expectOutcome(adding, DENIED, 'self-add');
		const crowded = await outcome(
			outsider.pb.collection('groups').create({
				name: 'Crowded',
				currency: '€',
				owner: mallory,
				members: [mallory, cast.owner.user!.id]
			})
		);
		expectOutcome(crowded, DENIED, 'group with a foreign member');
		const stolen = await outcome(
			outsider.pb.collection('groups').create({
				name: 'Stolen key',
				currency: '€',
				owner: mallory,
				members: [mallory],
				invite_key: A.group.invite_key
			})
		);
		expectOutcome(stolen, DENIED, 'group with a chosen invite key');
	});

	it('external ids cannot be planted on expenses through the collection API', async () => {
		for (const actor of MEMBERS) {
			const created = await outcome(
				cast[actor].pb.collection('expenses').create({
					...expenseRow(cast[actor], A),
					external_source: 'planted',
					external_id: 'x1'
				})
			);
			expectOutcome(created, DENIED, `${actor} create`);
			const updated = await outcome(
				cast[actor].pb.collection('expenses').update(A.expense.id, { external_id: 'x1' })
			);
			expectOutcome(updated, DENIED, `${actor} update`);
		}
		const admin = await adminClient();
		expect((await admin.collection('expenses').getOne(A.expense.id)).external_id).toBe('');
	});

	it('nobody can verify their own account through the users API', async () => {
		const email = uniqueEmail('selfverify');
		const password = 'sign-up-password-1';
		const account = { email, password, passwordConfirm: password, name: 'Eager' };
		const forged = await outcome(
			cast.anonymous.pb.collection('users').create({ ...account, verified: true })
		);
		expectOutcome(forged, DENIED, 'sign-up that claims to be verified');
		const created = await cast.anonymous.pb.collection('users').create(account);
		expect(created.verified).toBe(false);

		const session = new PocketBase(pbUrl());
		await session.collection('users').authWithPassword(email, password);
		expectOutcome(
			await outcome(session.collection('users').update(created.id, { verified: true })),
			DENIED,
			'self-verification'
		);
		const admin = await adminClient();
		expect((await admin.collection('users').getOne(created.id)).verified).toBe(false);
		const group = await outcome(
			session.send('/api/bananasplit/groups', {
				method: 'POST',
				body: { name: 'Sneaky', currency: '€', participants: [{ name: 'Zed One' }], me: 0 }
			})
		);
		expect(group, 'an account that is still unverified creates no group').toBe(403);
	});

	it('a member cannot attach a document to an expense, or upload into another group', async () => {
		const attached = newDocumentForm(A.group.id, A.expense.id);
		expectOutcome(
			await outcome(cast.member.pb.collection('expense_documents').create(attached)),
			DENIED,
			'attached upload'
		);
		expectOutcome(
			await outcome(
				cast.member.pb.collection('expense_documents').create(newDocumentForm(B.group.id))
			),
			DENIED,
			'upload into Beta'
		);
		expectOutcome(
			await outcome(cast.member.pb.collection('expense_documents').delete(A.attachedDoc.id)),
			DENIED,
			'delete an attached document'
		);
	});

	it('a prefs row cannot be moved to another user or group, or made for someone else', async () => {
		const prefs = A.prefs.member!;
		for (const body of [{ user: cast.owner.user!.id }, { group: B.group.id }]) {
			expectOutcome(
				await outcome(cast.member.pb.collection('user_group_prefs').update(prefs.id, body)),
				DENIED,
				JSON.stringify(body)
			);
		}
		expectOutcome(
			await outcome(
				cast.owner.pb
					.collection('user_group_prefs')
					.create({ user: cast.member.user!.id, group: B.group.id })
			),
			DENIED,
			'row for another user'
		);
	});
});

// ---------------------------------------------------------------------------------------------
// Custom routes
// ---------------------------------------------------------------------------------------------

type Call = (who: Who, w: World) => Promise<unknown>;

type RouteCase = {
	/** `METHOD /path`, exactly as in hooks/*.pb.js; the meta-test compares them. */
	route: string;
	call: Call;
	expect: Record<Actor, Expectation>;
	/** A superuser is not a `users` record: refused unless the route says otherwise. */
	superuser?: Expectation;
	/** The call changes the world, so each allowed actor gets a new one. */
	fresh?: boolean;
};

const PUBLIC: Record<Actor, Expectation> = {
	owner: 'ok',
	member: 'ok',
	former: 'ok',
	outsider: 'ok',
	unverified: 'ok',
	anonymous: 'ok'
};
const ANY_VERIFIED: Record<Actor, Expectation> = {
	...PUBLIC,
	unverified: 403,
	anonymous: 401
};
const GROUP_MEMBERS: Record<Actor, Expectation> = {
	owner: 'ok',
	member: 'ok',
	former: 404,
	outsider: 404,
	unverified: 403,
	anonymous: 401
};
const GROUP_OWNER: Record<Actor, Expectation> = { ...GROUP_MEMBERS, member: 403 };
const USER_ROUTE_SUPERUSER: Expectation = [401, 403];

const base = (w: World) => `/api/bananasplit/groups/${w.group.id}`;
const send = (who: Who, path: string, method = 'GET', body?: Record<string, unknown>) =>
	who.pb.send(path, { method, body });

/** The smallest export Spliit could have made: one participant and nothing spent yet. */
const spliitExport = (overrides: Record<string, unknown> = {}) => ({
	name: 'From Spliit',
	information: '',
	currency: '€',
	currencyCode: 'EUR',
	participants: [{ id: 'p1', name: 'Zed One' }],
	expenses: [],
	activities: [],
	...overrides
});

const expenseBody = (w: World, overrides: Record<string, unknown> = {}) => ({
	expenseDate: '2026-09-01',
	title: 'Lunch',
	amount: 1000,
	paidBy: w.participantOf.owner!.id,
	paidFor: [w.participantOf.owner!, w.participantOf.member!, w.gus].map((p) => ({
		participant: p.id,
		shares: 100
	})),
	splitMode: 'EVENLY',
	...overrides
});

const ROUTES: RouteCase[] = [
	{
		route: 'GET /api/bananasplit/config',
		call: (who) => send(who, '/api/bananasplit/config'),
		expect: PUBLIC,
		superuser: 'ok'
	},
	{
		// No rate is asked from the provider: the call is refused for its parameters before that.
		route: 'GET /api/bananasplit/rates',
		call: (who) => send(who, '/api/bananasplit/rates'),
		expect: { ...ANY_VERIFIED, owner: 400, member: 400, former: 400, outsider: 400 },
		superuser: [401, 403]
	},
	...['/landing', '/robots.txt', '/sitemap.xml'].map((path): RouteCase => {
		// Open to everyone. The test server has no built app, so /landing is a 404 here.
		const answer: Expectation = path === '/landing' ? ['ok', 404] : 'ok';
		return {
			route: `GET ${path}`,
			call: (who) => send(who, path),
			expect: Object.fromEntries(ACTORS.map((actor) => [actor, answer])) as Record<
				Actor,
				Expectation
			>,
			superuser: answer
		};
	}),
	...['POST /api/bananasplit/account/sign-out-everywhere', 'DELETE /api/bananasplit/account'].map(
		(route): RouteCase => ({
			route,
			// A wrong password stops the call before it changes anything, so the actors' accounts
			// survive. The real effects are in account.test.ts.
			call: (who) =>
				send(who, route.split(' ')[1], route.split(' ')[0], { password: 'not-the-password' }),
			expect: {
				...Object.fromEntries(ACTORS.map((actor) => [actor, 400])),
				anonymous: 401
			} as Record<Actor, Expectation>,
			superuser: USER_ROUTE_SUPERUSER
		})
	),
	{
		route: 'POST /api/bananasplit/account/restore',
		// Open to everyone, since a scheduled account cannot sign in; an unknown account is refused
		// like a wrong password. The real effects are in account.test.ts.
		call: (who) =>
			send(who, '/api/bananasplit/account/restore', 'POST', {
				email: 'nobody@example.com',
				password: 'not-the-password'
			}),
		expect: Object.fromEntries(ACTORS.map((actor) => [actor, 400])) as Record<Actor, Expectation>,
		superuser: 400
	},
	{
		route: 'GET /api/bananasplit/me',
		call: (who) => send(who, '/api/bananasplit/me'),
		expect: ANY_VERIFIED,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'GET /api/bananasplit/push/subscriptions',
		call: (who) => send(who, '/api/bananasplit/push/subscriptions'),
		expect: ANY_VERIFIED,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'POST /api/bananasplit/push/subscribe',
		call: (who) =>
			send(who, '/api/bananasplit/push/subscribe', 'POST', {
				endpoint: `https://push.example.test/matrix-${who.user?.id ?? 'anonymous'}`,
				keys: { p256dh: 'matrix-key', auth: 'matrix-auth' }
			}),
		expect: ANY_VERIFIED,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'POST /api/bananasplit/push/unsubscribe',
		call: (who) =>
			send(who, '/api/bananasplit/push/unsubscribe', 'POST', {
				endpoint: 'https://push.example.test/matrix-unknown'
			}),
		expect: ANY_VERIFIED,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		// Nobody in the matrix has registered this endpoint, so a verified caller gets the 404.
		route: 'POST /api/bananasplit/push/test',
		call: (who) =>
			send(who, '/api/bananasplit/push/test', 'POST', {
				endpoint: 'https://push.example.test/matrix-unknown'
			}),
		expect: {
			...(Object.fromEntries(ACTORS.map((actor) => [actor, 404])) as Record<Actor, Expectation>),
			unverified: 403,
			anonymous: 401
		},
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'POST /api/bananasplit/ai/receipt',
		// The feature is off on this server, so every signed-in caller is refused alike; who may use
		// it when it is on (members, an unattached picture, a writable group) is in receipt.test.ts.
		call: (who) => send(who, '/api/bananasplit/ai/receipt', 'POST', { documentId: 'nope' }),
		expect: {
			...Object.fromEntries(ACTORS.map((actor) => [actor, 403])),
			anonymous: 401
		} as Record<Actor, Expectation>,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'GET /api/bananasplit/balances/me',
		call: (who) => send(who, '/api/bananasplit/balances/me'),
		expect: ANY_VERIFIED,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'GET /api/bananasplit/groups/summary',
		call: (who) => send(who, '/api/bananasplit/groups/summary'),
		expect: ANY_VERIFIED,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'POST /api/bananasplit/groups',
		call: (who) =>
			send(who, '/api/bananasplit/groups', 'POST', {
				name: `Made by ${who.actor}`,
				currency: '€',
				participants: [{ name: 'Zed One' }],
				me: 0
			}),
		expect: ANY_VERIFIED,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		// Into an existing group it also needs to be a group the caller may change: spliit-import.test.ts.
		route: 'POST /api/bananasplit/groups/import',
		call: (who) =>
			send(who, '/api/bananasplit/groups/import', 'POST', {
				data: spliitExport({ name: `Imported by ${who.actor}` }),
				me: 'p1'
			}),
		expect: ANY_VERIFIED,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'PUT /api/bananasplit/groups/{groupId}',
		call: (who, w) =>
			send(who, base(w), 'PUT', {
				name: 'Edited',
				information: '',
				currency: '€',
				currencyCode: 'EUR'
			}),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'PUT /api/bananasplit/groups/{groupId}/hidden-categories',
		call: (who, w) => send(who, `${base(w)}/hidden-categories`, 'PUT', { categories: [] }),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'PUT /api/bananasplit/groups/{groupId}/pairwise-debts',
		call: (who, w) => send(who, `${base(w)}/pairwise-debts`, 'PUT', { pairwise: true }),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/groups/{groupId}/participants',
		call: (who, w) =>
			send(who, `${base(w)}/participants`, 'POST', { name: `Guest of ${who.actor}` }),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'PATCH /api/bananasplit/groups/{groupId}/participants/{participantId}',
		call: (who, w) =>
			send(who, `${base(w)}/participants/${w.gus.id}`, 'PATCH', { name: `Gus by ${who.actor}` }),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'DELETE /api/bananasplit/groups/{groupId}/participants/{participantId}',
		call: async (who, w) => {
			const admin = await adminClient();
			const spare = await admin
				.collection('participants')
				.create({ group: w.group.id, name: `Spare ${crypto.randomUUID().slice(0, 8)}` });
			return send(who, `${base(w)}/participants/${spare.id}`, 'DELETE');
		},
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/groups/{groupId}/participants/{participantId}/deactivate',
		call: (who, w) => send(who, `${base(w)}/participants/${w.gus.id}/deactivate`, 'POST'),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/groups/{groupId}/participants/{participantId}/activate',
		call: (who, w) => send(who, `${base(w)}/participants/${w.gus.id}/activate`, 'POST'),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/groups/{groupId}/invite/regenerate',
		call: (who, w) => send(who, `${base(w)}/invite/regenerate`, 'POST'),
		expect: GROUP_OWNER,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/groups/{groupId}/delete',
		call: (who, w) => send(who, `${base(w)}/delete`, 'POST'),
		expect: GROUP_OWNER,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/groups/{groupId}/restore',
		call: (who, w) => send(who, `${base(w)}/restore`, 'POST'),
		expect: GROUP_OWNER,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/invite-email/{groupId}',
		call: (who, w) =>
			send(who, `/api/bananasplit/invite-email/${w.group.id}`, 'POST', {
				email: 'matrix-invitee@example.com'
			}),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/groups/{groupId}/archive',
		call: (who, w) => send(who, `${base(w)}/archive`, 'POST'),
		expect: GROUP_OWNER,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'DELETE /api/bananasplit/groups/{groupId}/archive',
		call: (who, w) => send(who, `${base(w)}/archive`, 'DELETE'),
		expect: GROUP_OWNER,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/groups/{groupId}/expenses',
		call: (who, w) => send(who, `${base(w)}/expenses`, 'POST', expenseBody(w)),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'GET /api/bananasplit/groups/{groupId}/expenses',
		call: (who, w) => send(who, `${base(w)}/expenses`),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'GET /api/bananasplit/groups/{groupId}/expenses/by-external-id/{externalId}',
		call: async (who, w) => {
			const admin = await adminClient();
			await admin.collection('expenses').update(w.expense.id, { external_id: 'matrix-1' });
			return send(who, `${base(w)}/expenses/by-external-id/matrix-1`);
		},
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'PUT /api/bananasplit/groups/{groupId}/expenses/{expenseId}',
		call: (who, w) => send(who, `${base(w)}/expenses/${w.expense.id}`, 'PUT', expenseBody(w)),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'DELETE /api/bananasplit/groups/{groupId}/expenses/{expenseId}',
		call: (who, w) => send(who, `${base(w)}/expenses/${w.expense.id}`, 'DELETE'),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		// Any member, like deleting (bananasplit#177); restoring a live expense changes nothing.
		route: 'POST /api/bananasplit/groups/{groupId}/expenses/{expenseId}/restore',
		call: (who, w) => send(who, `${base(w)}/expenses/${w.expense.id}/restore`, 'POST'),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	...['pause', 'resume', 'stop'].map((action): RouteCase => ({
		route: `POST /api/bananasplit/groups/{groupId}/series/{seriesId}/${action}`,
		call: (who, w) => send(who, `${base(w)}/series/${w.series.id}/${action}`, 'POST', {}),
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	})),
	{
		route: 'POST /api/bananasplit/groups/{groupId}/leave',
		call: (who, w) => send(who, `${base(w)}/leave`, 'POST'),
		// The owner is a member, but may not leave without handing the group over.
		expect: { ...GROUP_MEMBERS, owner: 409 },
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/groups/{groupId}/members/{userId}/remove',
		call: (who, w) => send(who, `${base(w)}/members/${cast.member.user!.id}/remove`, 'POST'),
		expect: GROUP_OWNER,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/groups/{groupId}/transfer-ownership',
		call: (who, w) =>
			send(who, `${base(w)}/transfer-ownership`, 'POST', { userId: cast.member.user!.id }),
		expect: GROUP_OWNER,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/groups/{groupId}/participants/{participantId}/link',
		// Owner and member are authorised, but already have a participant: a 409 only they can reach.
		call: (who, w) => send(who, `${base(w)}/participants/${w.gus.id}/link`, 'POST', {}),
		expect: { ...GROUP_MEMBERS, owner: 409, member: 409 },
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'POST /api/bananasplit/groups/{groupId}/participants/{participantId}/unlink',
		call: (who, w) => {
			const own = w.participantOf[who.actor as 'owner' | 'member'] ?? w.participantOf.member!;
			return send(who, `${base(w)}/participants/${own.id}/unlink`, 'POST');
		},
		expect: GROUP_MEMBERS,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'GET /api/bananasplit/invite/{code}',
		call: (who, w) => send(who, `/api/bananasplit/invite/${w.group.invite_key}`),
		expect: ANY_VERIFIED,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'POST /api/bananasplit/invite/{code}/join',
		call: (who, w) =>
			send(who, `/api/bananasplit/invite/${w.group.invite_key}/join`, 'POST', {
				newParticipantName: `Newcomer ${who.actor}`
			}),
		expect: ANY_VERIFIED,
		superuser: USER_ROUTE_SUPERUSER,
		fresh: true
	},
	{
		route: 'GET /api/bananasplit/groups/{groupId}/changes',
		call: (who, w) => send(who, `${base(w)}/changes`),
		// Someone who used to be in the group is told so (403); a stranger gets the plain 404.
		expect: { ...GROUP_MEMBERS, former: 403 },
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'GET /api/bananasplit/sync/groups',
		call: (who) => send(who, '/api/bananasplit/sync/groups'),
		expect: ANY_VERIFIED,
		superuser: USER_ROUTE_SUPERUSER
	},
	{
		route: 'GET /api/bananasplit/admin/integrity',
		call: (who) => send(who, '/api/bananasplit/admin/integrity'),
		expect: {
			owner: [401, 403],
			member: [401, 403],
			former: [401, 403],
			outsider: [401, 403],
			unverified: [401, 403],
			anonymous: [401, 403]
		},
		superuser: 'ok'
	}
];

describe.each(ROUTES)('route: $route', (spec) => {
	it.each(ACTORS)('%s', async (actor) => {
		const who = cast[actor];
		const wanted = spec.expect[actor];
		const w = spec.fresh && wanted === 'ok' ? await freshAlpha() : A;
		const admin = await adminClient();
		const before = (await admin.collection('groups').getOne(w.group.id)).updated;

		expectOutcome(await outcome(spec.call(who, w)), wanted, actor);

		if (wanted !== 'ok') {
			const after = (await admin.collection('groups').getOne(w.group.id)).updated;
			expect(after, 'a refused call leaves the group as it was').toBe(before);
		}
	});

	it('superuser', async () => {
		const admin = await adminClient();
		const result = await outcome(spec.call({ pb: admin, user: null, actor: 'anonymous' }, A));
		expectOutcome(result, spec.superuser ?? USER_ROUTE_SUPERUSER, 'superuser');
	});
});

// ---------------------------------------------------------------------------------------------
// Routes: ids that belong to another group, and what each route returns
// ---------------------------------------------------------------------------------------------

describe('routes: ids of another group', () => {
	const mine = () => base(A);
	const asMember = () => cast.member;

	it('an expense id of another group in the URL is a 404', async () => {
		const put = await outcome(
			send(asMember(), `${mine()}/expenses/${B.expense.id}`, 'PUT', expenseBody(A))
		);
		const del = await outcome(send(asMember(), `${mine()}/expenses/${B.expense.id}`, 'DELETE'));
		expect(put).toBe(404);
		expect(del).toBe(404);
		const admin = await adminClient();
		expect(await admin.collection('expenses').getOne(B.expense.id)).toBeTruthy();
	});

	it('a series id of another group in the URL is a 404', async () => {
		for (const action of ['pause', 'resume', 'stop']) {
			expect(
				await outcome(send(asMember(), `${mine()}/series/${B.series.id}/${action}`, 'POST', {})),
				action
			).toBe(404);
		}
		const admin = await adminClient();
		expect((await admin.collection('recurring_series').getOne(B.series.id)).status).toBe('active');
	});

	it('a group the caller is not in is a 404 whatever the id behind it', async () => {
		const other = base(B);
		const calls: [string, () => Promise<unknown>][] = [
			[
				'PUT expense',
				() => send(asMember(), `${other}/expenses/${B.expense.id}`, 'PUT', expenseBody(A))
			],
			['DELETE expense', () => send(asMember(), `${other}/expenses/${B.expense.id}`, 'DELETE')],
			[
				'restore expense',
				() => send(asMember(), `${other}/expenses/${B.expense.id}/restore`, 'POST')
			],
			['pause series', () => send(asMember(), `${other}/series/${B.series.id}/pause`, 'POST', {})],
			[
				'resume series',
				() => send(asMember(), `${other}/series/${B.series.id}/resume`, 'POST', {})
			],
			['stop series', () => send(asMember(), `${other}/series/${B.series.id}/stop`, 'POST', {})],
			['POST expense', () => send(asMember(), `${other}/expenses`, 'POST', expenseBody(A))],
			['changes', () => send(asMember(), `${other}/changes`)],
			['regenerate', () => send(asMember(), `${other}/invite/regenerate`, 'POST')],
			['leave', () => send(asMember(), `${other}/leave`, 'POST')]
		];
		for (const [name, call] of calls) expect(await outcome(call()), name).toBe(404);
	});

	it('participants of another group cannot be linked, unlinked, renamed or removed', async () => {
		const foreign = B.participantOf.owner!;
		expect(
			await outcome(send(cast.owner, `${mine()}/participants/${foreign.id}/link`, 'POST', {}))
		).toBe(404);
		expect(
			await outcome(send(cast.owner, `${mine()}/participants/${foreign.id}/unlink`, 'POST'))
		).toBe(404);
		expect(
			await outcome(
				send(cast.owner, `${mine()}/participants/${foreign.id}`, 'PATCH', { name: 'Hijacked' })
			)
		).toBe(404);
		expect(await outcome(send(cast.owner, `${mine()}/participants/${foreign.id}`, 'DELETE'))).toBe(
			404
		);
		const admin = await adminClient();
		const stored = await admin.collection('participants').getOne(foreign.id);
		expect(stored.group).toBe(B.group.id);
		expect(stored.name).toBe(foreign.name);
	});

	it('removing or promoting someone who is not a member of the group is refused', async () => {
		const outsiderId = cast.outsider.user!.id;
		expect(await outcome(send(cast.owner, `${mine()}/members/${outsiderId}/remove`, 'POST'))).toBe(
			404
		);
		expect(
			await outcome(
				send(cast.owner, `${mine()}/transfer-ownership`, 'POST', { userId: outsiderId })
			)
		).toBe(400);
		const admin = await adminClient();
		expect((await admin.collection('groups').getOne(A.group.id)).owner).toBe(cast.owner.user!.id);
	});

	it('an expense cannot point at another group’s participants or documents', async () => {
		const foreign = B.participantOf.owner!;
		const cases: [string, Record<string, unknown>][] = [
			['payer', { paidBy: foreign.id }],
			[
				'paid-for',
				{
					paidFor: [
						{ participant: A.participantOf.owner!.id, shares: 100 },
						{ participant: foreign.id, shares: 100 }
					]
				}
			],
			['document', { documents: [B.looseDoc.id] }]
		];
		const admin = await adminClient();
		const count = async () => (await admin.collection('expenses').getList(1, 1)).totalItems;
		const before = await count();
		for (const [name, overrides] of cases) {
			expect(
				await outcome(send(cast.owner, `${mine()}/expenses`, 'POST', expenseBody(A, overrides))),
				name
			).toBe(400);
		}
		expect(await count()).toBe(before);
		expect((await admin.collection('expense_documents').getOne(B.looseDoc.id)).expense).toBe('');
	});

	it('a joiner cannot claim a participant of another group through this group’s invite', async () => {
		const stranger = await createUser();
		const foreign = B.participantOf.owner!;
		const status = await outcome(
			stranger.pb.send(`/api/bananasplit/invite/${A.group.invite_key}/join`, {
				method: 'POST',
				body: { participantId: foreign.id }
			})
		);
		expect(status).toBe(404);
		const admin = await adminClient();
		expect((await admin.collection('participants').getOne(foreign.id)).user).toBe(
			cast.outsider.user!.id
		);
	});
});

describe('routes: nothing leaks between groups', () => {
	type Feed = {
		group: { id: string } | null;
		participants: { group: string }[];
		expenses: { id: string; group: string; expand?: Record<string, unknown> }[];
		series: { group: string }[];
		deleted: { collection: string; id: string }[];
	};
	const feedOf = (who: Who, w: World, query = '') =>
		who.pb.send<Feed>(`${base(w)}/changes${query}`, { method: 'GET' });

	it('the change feed holds only the group’s own rows and deletions', async () => {
		const alpha = await feedOf(cast.owner, A, '?limit=500');
		const beta = await feedOf(cast.outsider, B, '?limit=500');

		expect(alpha.group?.id).toBe(A.group.id);
		expect(alpha.participants.every((p) => p.group === A.group.id)).toBe(true);
		expect(alpha.expenses.every((e) => e.group === A.group.id)).toBe(true);
		expect(alpha.series.every((s) => s.group === A.group.id)).toBe(true);
		expect(alpha.expenses.map((e) => e.id)).toContain(A.expense.id);
		expect(alpha.expenses.map((e) => e.id)).not.toContain(B.expense.id);

		const alphaDeleted = alpha.deleted.map((d) => d.id);
		expect(alphaDeleted).toContain(A.tombstone.record_id);
		expect(alphaDeleted).not.toContain(B.tombstone.record_id);
		expect(beta.deleted.map((d) => d.id)).toContain(B.tombstone.record_id);
		expect(beta.deleted.map((d) => d.id)).not.toContain(A.tombstone.record_id);
	});

	it('the feed does not announce who left or was removed', async () => {
		const alpha = await feedOf(cast.owner, A, '?limit=500');
		expect(alpha.deleted.filter((d) => d.collection === 'members')).toEqual([]);
		expect(JSON.stringify(alpha)).not.toContain(cast.former.user!.email);
	});

	it('sync/groups lists a person’s own groups and their own removals only', async () => {
		type Sync = { groups: { id: string }[]; removedGroups: { id: string }[] };
		const get = (who: Who) => who.pb.send<Sync>('/api/bananasplit/sync/groups', { method: 'GET' });

		const owner = await get(cast.owner);
		expect(owner.groups.map((g) => g.id)).toContain(A.group.id);
		expect(owner.groups.map((g) => g.id)).not.toContain(B.group.id);
		expect(owner.removedGroups.map((g) => g.id)).not.toContain(A.group.id);

		const former = await get(cast.former);
		expect(former.groups.map((g) => g.id)).not.toContain(A.group.id);
		expect(former.removedGroups.map((g) => g.id)).toContain(A.group.id);

		const outsider = await get(cast.outsider);
		expect(outsider.groups.map((g) => g.id)).toContain(B.group.id);
		expect(outsider.groups.map((g) => g.id)).not.toContain(A.group.id);
		expect(outsider.removedGroups).toEqual([]);
	});

	it('me describes only the caller’s groups and participants', async () => {
		type Me = { groups: { id: string; participants: { id: string }[] }[] };
		const get = (who: Who) => who.pb.send<Me>('/api/bananasplit/me', { method: 'GET' });
		const member = await get(cast.member);
		expect(member.groups.map((g) => g.id)).toContain(A.group.id);
		expect(member.groups.map((g) => g.id)).not.toContain(B.group.id);
		const ids = member.groups.flatMap((g) => g.participants.map((p) => p.id));
		const beta = await cast.outsider.pb.collection('participants').getFullList({
			filter: `group = "${B.group.id}"`
		});
		for (const p of beta) expect(ids).not.toContain(p.id);
		for (const who of [cast.outsider, cast.former]) {
			expect((await get(who)).groups.map((g) => g.id)).not.toContain(A.group.id);
		}
	});

	it('a friendly name from another group resolves to nothing', async () => {
		const stranger = await cast.outsider.pb
			.collection('participants')
			.getFirstListItem(`group = "${B.group.id}"`);
		await expect(
			cast.member.pb.send(`/api/bananasplit/groups/${A.group.id}/expenses`, {
				method: 'POST',
				body: {
					title: 'Dinner',
					amount: 1000,
					paidBy: stranger.name,
					split: { mode: 'EVENLY', participants: [stranger.name] }
				}
			})
		).rejects.toMatchObject({ status: 400 });
	});

	it('the groups summary lists only the caller’s groups', async () => {
		type Summary = { groups: { id: string }[] };
		const get = (who: Who) =>
			who.pb.send<Summary>('/api/bananasplit/groups/summary', { method: 'GET' });
		expect((await get(cast.member)).groups.map((g) => g.id)).toContain(A.group.id);
		expect((await get(cast.member)).groups.map((g) => g.id)).not.toContain(B.group.id);
		expect((await get(cast.outsider)).groups.map((g) => g.id)).not.toContain(A.group.id);
		expect((await get(cast.former)).groups.map((g) => g.id)).not.toContain(A.group.id);
	});

	it('an invite preview shows a stranger only the group name and who can be claimed', async () => {
		const preview = await cast.outsider.pb.send<Record<string, unknown>>(
			`/api/bananasplit/invite/${A.group.invite_key}`,
			{ method: 'GET' }
		);
		expect(Object.keys(preview).sort()).toEqual(
			['alreadyMember', 'canAddParticipant', 'groupName', 'unclaimedParticipants'].sort()
		);
		const text = JSON.stringify(preview);
		for (const secret of [A.group.id, A.group.invite_key, cast.owner.user!.email]) {
			expect(text).not.toContain(secret);
		}
	});

	it('the old invite link stops working for the preview and the join', async () => {
		const w = await freshAlpha();
		const oldKey = w.group.invite_key as string;
		await cast.owner.pb.send(`${base(w)}/invite/regenerate`, { method: 'POST' });
		for (const path of [
			`/api/bananasplit/invite/${oldKey}`,
			`/api/bananasplit/invite/${oldKey}/join`
		]) {
			const status = await outcome(
				cast.outsider.pb.send(path, {
					method: path.endsWith('/join') ? 'POST' : 'GET',
					body: path.endsWith('/join') ? { newParticipantName: 'Late' } : undefined
				})
			);
			expect(status, path).toBe(404);
		}
	});
});

describe('routes: hostile input', () => {
	const INJECTIONS = [
		"x' || true || '",
		'" || 1=1 || "',
		'%27%20OR%201=1',
		'../../etc/passwd',
		'{:id}'
	];

	it('query parameters of the change feed never widen what it returns', async () => {
		for (const cursor of INJECTIONS) {
			const answer = await cast.owner.pb
				.send<{ expenses: { group: string }[]; participants: { group: string }[] }>(
					`${base(A)}/changes`,
					{ method: 'GET', query: { cursor, limit: '500' } }
				)
				.catch((err: ClientResponseError) => err);
			if (answer instanceof ClientResponseError) {
				expect(answer.status, cursor).toBe(400);
			} else {
				expect(
					answer.expenses.every((e) => e.group === A.group.id),
					cursor
				).toBe(true);
				expect(
					answer.participants.every((p) => p.group === A.group.id),
					cursor
				).toBe(true);
			}
		}
		for (const limit of ['0', '-1', '9999999', "1' || true", 'abc']) {
			const status = await outcome(
				cast.owner.pb.send(`${base(A)}/changes`, { method: 'GET', query: { limit } })
			);
			expect([200, 400], limit).toContain(status);
		}
	});

	it('odd invite codes, group ids and record ids are a plain 404, never a match', async () => {
		for (const bad of INJECTIONS) {
			const code = encodeURIComponent(bad);
			expect(await outcome(send(cast.outsider, `/api/bananasplit/invite/${code}`)), bad).toBe(404);
			expect(await outcome(send(cast.owner, `/api/bananasplit/groups/${code}/changes`)), bad).toBe(
				404
			);
			expect(await outcome(send(cast.owner, `${base(A)}/expenses/${code}`, 'DELETE')), bad).toBe(
				404
			);
			expect(
				await outcome(send(cast.owner, `${base(A)}/participants/${code}/unlink`, 'POST')),
				bad
			).toBe(404);
		}
	});

	it('a client cannot choose the owed amounts of an expense', async () => {
		const w = await freshAlpha();
		const body = expenseBody(w, {
			paidFor: [w.participantOf.owner!, w.participantOf.member!, w.gus].map((p) => ({
				participant: p.id,
				shares: 100,
				amount: 999
			})),
			created_by: cast.outsider.user!.id,
			rev: 50,
			external_id: 'planted'
		});
		const created = await cast.owner.pb.send<RecordModel>(`${base(w)}/expenses`, {
			method: 'POST',
			body
		});
		const admin = await adminClient();
		const rows = await admin
			.collection('expense_paid_for')
			.getFullList({ filter: admin.filter('expense = {:e}', { e: created.id }) });
		expect(rows).toHaveLength(3);
		expect(rows.reduce((sum, row) => sum + row.amount, 0)).toBe(1000);
		expect(rows.map((row) => row.amount).sort()).toEqual([333, 333, 334]);
		const stored = await admin.collection('expenses').getOne(created.id);
		expect(stored).toMatchObject({ created_by: cast.owner.user!.id, rev: 1, external_id: '' });
	});

	it('a group edit cannot change who owns it or who is in it', async () => {
		const w = await freshAlpha();
		await cast.owner.pb.send(base(w), {
			method: 'PUT',
			body: {
				name: 'Edited',
				currency: '€',
				currencyCode: 'EUR',
				participants: w.participants.map((p) => ({
					id: p.id,
					name: p.name,
					user: cast.outsider.user!.id
				})),
				owner: cast.outsider.user!.id,
				members: [cast.outsider.user!.id],
				invite_key: 'b'.repeat(32)
			}
		});
		const admin = await adminClient();
		const stored = await admin.collection('groups').getOne(w.group.id);
		expect(stored.owner).toBe(cast.owner.user!.id);
		expect(stored.members).not.toContain(cast.outsider.user!.id);
		expect(stored.invite_key).toBe(w.group.invite_key);
		const participants = await admin
			.collection('participants')
			.getFullList({ filter: admin.filter('group = {:g}', { g: w.group.id }) });
		expect(participants.some((p) => p.user === cast.outsider.user!.id)).toBe(false);
	});
});

// ---------------------------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------------------------

describe('expense document files', () => {
	const url = (doc: RecordModel, token?: string) =>
		`${pbUrl()}/api/files/expense_documents/${doc.id}/${doc.file}${
			token ? `?token=${encodeURIComponent(token)}` : ''
		}`;
	const tokenFor = async (who: Who) => (who.user ? await who.pb.files.getToken() : undefined);

	it('are served only to verified members of the document’s group, with a file token', async () => {
		const wanted: Record<Actor, number[]> = {
			owner: [200],
			member: [200],
			former: [403, 404],
			outsider: [403, 404],
			unverified: [403, 404],
			anonymous: [403, 404]
		};
		for (const actor of ACTORS) {
			const status = (await fetch(url(A.looseDoc, await tokenFor(cast[actor])))).status;
			expect(wanted[actor], `${actor} fetching an Alpha document`).toContain(status);
		}
	});

	it('are not served without a token, even to a member', async () => {
		for (const doc of [A.looseDoc, A.attachedDoc]) {
			expect([403, 404]).toContain((await fetch(url(doc))).status);
		}
		expect([403, 404]).toContain((await fetch(url(A.looseDoc, 'not-a-token'))).status);
		expect([403, 404]).toContain((await fetch(`${url(A.looseDoc)}?thumb=100x100`)).status);
	});

	it('are not served to the owner of a different group', async () => {
		const token = await tokenFor(cast.outsider);
		expect([403, 404]).toContain((await fetch(url(A.attachedDoc, token))).status);
		expect((await fetch(url(B.attachedDoc, token))).status).toBe(200);
		const ownersToken = await tokenFor(cast.owner);
		expect([403, 404]).toContain((await fetch(url(B.attachedDoc, ownersToken))).status);
	});
});

// ---------------------------------------------------------------------------------------------
// Meta: a route or collection without a row here fails the build
// ---------------------------------------------------------------------------------------------

describe('the matrix covers everything', () => {
	const hooksDir = fileURLToPath(new URL('../../hooks/', import.meta.url));

	function registeredRoutes(): string[] {
		const found: string[] = [];
		for (const file of readdirSync(hooksDir).filter((f) => f.endsWith('.pb.js'))) {
			const source = readFileSync(`${hooksDir}${file}`, 'utf8');
			for (const match of source.matchAll(
				/routerAdd\(\s*['"`]([A-Z]+)['"`]\s*,\s*['"`]([^'"`]+)['"`]/g
			)) {
				found.push(`${match[1]} ${match[2]}`);
			}
		}
		return found.sort();
	}

	it('has a row for every route registered in hooks/*.pb.js, and none for a route that is gone', () => {
		const registered = registeredRoutes();
		expect(registered.length).toBeGreaterThan(10);
		expect(ROUTES.map((r) => r.route).sort()).toEqual(registered);
	});

	it('has a row for every collection in the database', async () => {
		const admin = await adminClient();
		const collections = (await admin.collections.getFullList())
			.filter((c) => !c.system)
			.map((c) => c.name)
			.sort();
		const covered = new Set(READS.map((spec) => spec.name));
		expect([...covered].sort()).toEqual(collections);
		const written = new Set(WRITES.map((spec) => spec.collection.split(' ')[0]));
		expect([...written].sort()).toEqual(collections);
	});

	it('lists every actor for every route', () => {
		for (const route of ROUTES)
			expect(Object.keys(route.expect).sort(), route.route).toEqual([...ACTORS].sort());
	});

	it('finds routes the way the matrix names them', () => {
		expect(registeredRoutes()).toContain('GET /api/bananasplit/config');
		expect(registeredRoutes()).toContain('POST /api/bananasplit/groups');
	});
});
