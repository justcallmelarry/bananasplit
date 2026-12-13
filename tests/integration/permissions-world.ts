/// <reference types="node" />
import type PocketBase from 'pocketbase';
import type { RecordModel } from 'pocketbase';
import { addGuest, createExpense, createGroup, tinyPng, type TestUser } from './fixtures.js';
import { adminClient, client, createUser, sql } from './harness.js';

/**
 * The cast of the permission matrix. Relative to the group "Alpha" they are: its `owner`, a plain
 * `member`, a `former` member (left through the route), an `outsider` (owns another group,
 * "Beta"), an `unverified` account that was added to Alpha, and `anonymous`.
 */
export const ACTORS = ['owner', 'member', 'former', 'outsider', 'unverified', 'anonymous'] as const;
export type Actor = (typeof ACTORS)[number];

export type Who = { pb: PocketBase; user: RecordModel | null; actor: Actor };

export type Cast = Record<Actor, Who>;

export async function createCast(): Promise<Cast> {
	const make = async (actor: Actor, verified = true): Promise<Who> => {
		const u: TestUser = await createUser(undefined, { name: `Perm ${actor}`, verified });
		return { pb: u.pb, user: u.user, actor };
	};
	return {
		owner: await make('owner'),
		member: await make('member'),
		former: await make('former'),
		outsider: await make('outsider'),
		unverified: await make('unverified', false),
		anonymous: { pb: client(), user: null, actor: 'anonymous' }
	};
}

type Linked = 'owner' | 'member' | 'former' | 'unverified';

export type World = {
	group: RecordModel;
	/** The linked participant of each person who belongs, or belonged, to the group. */
	participantOf: Partial<Record<Linked, RecordModel>>;
	gus: RecordModel;
	participants: RecordModel[];
	expense: RecordModel;
	paidFor: RecordModel[];
	series: RecordModel;
	activity: RecordModel;
	/** A document not yet attached to an expense, and one that is. */
	looseDoc: RecordModel;
	attachedDoc: RecordModel;
	tombstone: RecordModel;
	rateCache: RecordModel;
	inviteMail: RecordModel;
	pushSubscription: RecordModel;
	prefs: Partial<Record<Linked, RecordModel>>;
};

const asUser = (who: Who) => who.user as RecordModel;
const asTestUser = (who: Who): TestUser => ({
	pb: who.pb,
	user: asUser(who),
	email: '',
	password: ''
});

function documentForm(groupId: string, expenseId?: string): FormData {
	const form = new FormData();
	form.append('group', groupId);
	form.append('file', tinyPng(), 'receipt.png');
	form.append('width', '1');
	form.append('height', '1');
	if (expenseId) form.append('expense', expenseId);
	return form;
}

export const newDocumentForm = documentForm;

/**
 * A group with one of everything in it. `roles.owner` owns it; the others are added as members,
 * and `former` then leaves through the real route, so the state is what production would have.
 */
export async function buildWorld(
	cast: Cast,
	name: string,
	roles: { owner: Actor; members?: Linked[] }
): Promise<World> {
	const admin = await adminClient();
	const ownerWho = cast[roles.owner];
	const memberRoles = roles.members ?? [];
	const whoIs = (role: Linked): Who | null =>
		role === 'owner' ? ownerWho : memberRoles.includes(role) ? cast[role] : null;
	const { group, participantOf } = await createGroup(
		asTestUser(ownerWho),
		memberRoles.map((role) => asTestUser(cast[role])),
		{ name }
	);
	const byRole: Partial<Record<Linked, RecordModel>> = {};
	for (const role of ['owner', ...memberRoles] as Linked[]) {
		const who = whoIs(role);
		if (who?.user) byRole[role] = participantOf[who.user.id];
	}
	const gus = await addGuest(group, `Gus of ${name}`);
	const linked = Object.values(byRole) as RecordModel[];
	const payer = linked[0];

	const { expense, rows } = await createExpense(
		group,
		payer,
		[...linked, gus].map((participant) => ({ participant, amount: 100 }))
	);
	const [series, activity, looseDoc, attachedDoc, doomed] = await Promise.all([
		admin.collection('recurring_series').create({
			group: group.id,
			rule: 'MONTHLY',
			anchor_day: 1,
			next_date: '2026-10-01',
			status: 'active',
			last_expense: expense.id,
			occurrences: 1,
			rev: 1
		}),
		admin.collection('activities').create({
			group: group.id,
			user: asUser(ownerWho).id,
			activity_type: 'CREATE_EXPENSE',
			expense: expense.id
		}),
		admin.collection('expense_documents').create(documentForm(group.id)),
		admin.collection('expense_documents').create(documentForm(group.id, expense.id)),
		createExpense(group, payer, [{ participant: payer, amount: 50 }], { title: 'Doomed' })
	]);
	await admin.collection('expenses').delete(doomed.expense.id);
	const tombstone = await admin
		.collection('tombstones')
		.getFirstListItem(admin.filter('record_id = {:r}', { r: doomed.expense.id }));

	const rateCache = await admin
		.collection('rate_cache')
		.create({ key: `perm-${group.id}`, body: '[]', fetched_at: Date.now() });

	const inviteMail = await admin.collection('invite_mails').create({
		group: group.id,
		user: asUser(ownerWho).id,
		email_hash: `perm-${group.id}`
	});

	const pushSubscription = await admin.collection('push_subscriptions').create({
		user: asUser(ownerWho).id,
		endpoint: `https://push.example.test/perm-${group.id}`,
		p256dh: 'perm-key',
		auth: 'perm-auth'
	});

	// Old enough not to count against the owner's daily limit on invitation mails.
	sql(
		'UPDATE invite_mails SET created = ? WHERE id = ?',
		'2020-01-01 00:00:00.000Z',
		inviteMail.id
	);

	const prefs: Partial<Record<Linked, RecordModel>> = {};
	await Promise.all(
		(['owner', 'member', 'former', 'unverified'] as const).map(async (role) => {
			const who = whoIs(role);
			if (!who?.user) return;
			prefs[role] = await admin
				.collection('user_group_prefs')
				.create({ user: who.user.id, group: group.id, favorite: true });
		})
	);

	if (memberRoles.includes('former')) {
		await cast.former.pb.send(`/api/bananasplit/groups/${group.id}/leave`, { method: 'POST' });
	}

	const participants = await admin
		.collection('participants')
		.getFullList({ filter: admin.filter('group = {:g}', { g: group.id }) });
	return {
		group: await admin.collection('groups').getOne(group.id),
		participantOf: byRole,
		gus,
		participants,
		expense,
		paidFor: rows,
		series,
		activity,
		looseDoc,
		attachedDoc,
		tombstone,
		rateCache,
		inviteMail,
		pushSubscription,
		prefs
	};
}

/** Alpha: all roles. Used for the shared, read-only checks. */
export const buildAlpha = (cast: Cast) =>
	buildWorld(cast, 'Alpha', { owner: 'owner', members: ['member', 'former', 'unverified'] });

/** Beta: the outsider's own group, which nobody else may see. */
export const buildBeta = (cast: Cast) => buildWorld(cast, 'Beta', { owner: 'outsider' });
