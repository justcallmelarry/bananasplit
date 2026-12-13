/// <reference types="node" />
import PocketBase, { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import {
	addGuest,
	createExpense,
	createGroup,
	deleteAccountNow,
	type TestUser
} from './fixtures.js';
import {
	adminClient,
	client,
	createUser,
	pbUrl,
	tokenFromMail,
	uniqueEmail,
	USER_PASSWORD,
	waitForMail
} from './harness.js';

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

const deleteAccount = (pb: PocketBase, password: string | undefined) =>
	pb.send('/api/bananasplit/account', { method: 'DELETE', body: { password } });
const signOutEverywhere = (pb: PocketBase, password: string | undefined) =>
	pb.send('/api/bananasplit/account/sign-out-everywhere', { method: 'POST', body: { password } });

const exists = async (collection: string, id: string) =>
	(await adminClient())
		.collection(collection)
		.getOne(id)
		.then(
			() => true,
			() => false
		);

const sessionWithToken = (token: string, record: RecordModel) => {
	const pb = new PocketBase(pbUrl());
	pb.authStore.save(token, record);
	return pb;
};

const refreshStatus = async (pb: PocketBase) => {
	try {
		await pb.collection('users').authRefresh();
		return 200;
	} catch (err) {
		return (err as ClientResponseError).status;
	}
};

/** Paid minus owed per participant, from the stored amounts. */
async function balances(groupId: string): Promise<Record<string, number>> {
	const admin = await adminClient();
	const result: Record<string, number> = {};
	const expenses = await admin
		.collection('expenses')
		.getFullList({ filter: admin.filter('group = {:g}', { g: groupId }) });
	for (const expense of expenses) {
		result[expense.paid_by] = (result[expense.paid_by] ?? 0) + expense.amount;
	}
	const rows = await admin
		.collection('expense_paid_for')
		.getFullList({ filter: admin.filter('expense.group = {:g}', { g: groupId }) });
	for (const row of rows) result[row.participant] = (result[row.participant] ?? 0) - row.amount;
	return result;
}

describe('DELETE /api/bananasplit/account', () => {
	it('refuses a wrong or missing password and changes nothing', async () => {
		const user = await createUser();
		const { group } = await createGroup(user);

		const wrong = await fails(deleteAccount(user.pb, 'not-the-password'));
		expect(wrong.status).toBe(400);
		expect(wrong.data.password.code).toBe('wrongPassword');
		expect((await fails(deleteAccount(user.pb, undefined))).data.password.code).toBe(
			'wrongPassword'
		);
		expect((await fails(deleteAccount(user.pb, ''))).status).toBe(400);

		expect(await exists('users', user.user.id)).toBe(true);
		expect(await exists('groups', group.id)).toBe(true);
	});

	it('needs a session', async () => {
		expect((await fails(deleteAccount(client(), USER_PASSWORD))).status).toBe(401);
	});

	it('deletes a group the user is alone in, with everything in it', async () => {
		const user = await createUser();
		const { group, participantOf } = await createGroup(user);
		const mine = participantOf[user.user.id];
		const gus = await addGuest(group, 'Gus');
		const { expense } = await createExpense(group, mine, [
			{ participant: mine, amount: 500 },
			{ participant: gus, amount: 500 }
		]);

		await deleteAccountNow(user);

		expect(await exists('users', user.user.id)).toBe(false);
		expect(await exists('groups', group.id)).toBe(false);
		expect(await exists('participants', mine.id)).toBe(false);
		expect(await exists('participants', gus.id)).toBe(false);
		expect(await exists('expenses', expense.id)).toBe(false);
	});

	it('hands a group with other members to the earliest-joined of them', async () => {
		const owner = await createUser(undefined, { name: 'Olive' });
		const max = await createUser(undefined, { name: 'Max' });
		const mia = await createUser(undefined, { name: 'Mia' });
		const { group, participantOf } = await createGroup(owner, [max, mia]);
		const [pOlive, pMax, pMia] = [owner, max, mia].map((u) => participantOf[u.user.id]);
		const gus = await addGuest(group, 'Gus');
		await createExpense(group, pOlive, [
			{ participant: pOlive, amount: 300 },
			{ participant: pMax, amount: 300 },
			{ participant: pMia, amount: 300 },
			{ participant: gus, amount: 100 }
		]);
		const before = await balances(group.id);

		await deleteAccountNow(owner);

		const admin = await adminClient();
		const after = await admin.collection('groups').getOne(group.id);
		expect(after.owner).toBe(max.user.id);
		expect(after.members).toEqual([max.user.id, mia.user.id]);
		expect((await admin.collection('participants').getOne(pOlive.id)).user).toBe('');
		expect((await admin.collection('participants').getOne(pMax.id)).user).toBe(max.user.id);
		expect(await balances(group.id)).toEqual(before);
		expect(await exists('users', owner.user.id)).toBe(false);
	});

	it('turns a plain member into a guest participant and leaves the group as it was', async () => {
		const owner = await createUser();
		const member = await createUser();
		const { group, participantOf } = await createGroup(owner, [member]);
		const [pOwner, pMember] = [owner, member].map((u) => participantOf[u.user.id]);
		await createExpense(group, pMember, [
			{ participant: pOwner, amount: 400 },
			{ participant: pMember, amount: 400 }
		]);
		const before = await balances(group.id);

		await deleteAccountNow(member);

		const admin = await adminClient();
		const after = await admin.collection('groups').getOne(group.id);
		expect(after.owner).toBe(owner.user.id);
		expect(after.members).toEqual([owner.user.id]);
		const guest = await admin.collection('participants').getOne(pMember.id);
		expect(guest.user).toBe('');
		expect(guest.name).toBe(pMember.name);
		expect(await balances(group.id)).toEqual(before);
		expect(await exists('users', member.user.id)).toBe(false);
	});

	it('works across several groups at once, and the former member is told by the feed', async () => {
		const leaver = await createUser();
		const other = await createUser();
		const alone = await createGroup(leaver);
		const owned = await createGroup(leaver, [other]);
		const joined = await createGroup(other, [leaver]);

		await deleteAccountNow(leaver);

		expect(await exists('groups', alone.group.id)).toBe(false);
		const admin = await adminClient();
		expect((await admin.collection('groups').getOne(owned.group.id)).owner).toBe(other.user.id);
		expect((await admin.collection('groups').getOne(joined.group.id)).members).toEqual([
			other.user.id
		]);
		const tombstones = await admin.collection('tombstones').getFullList({
			filter: admin.filter('collection = "members" && record_id = {:u}', { u: leaver.user.id })
		});
		expect(tombstones.map((t) => t.group).sort()).toEqual(
			[alone.group.id, owned.group.id, joined.group.id].sort()
		);
	});

	it('removes the account for good: its sessions fail and its own data is gone', async () => {
		const user = await createUser();
		const other = await createUser();
		const { group, participantOf } = await createGroup(other, [user]);
		const admin = await adminClient();
		await admin.collection('user_group_prefs').create({
			user: user.user.id,
			group: group.id,
			favorite: true
		});
		const { expense: created } = await createExpense(group, participantOf[other.user.id], [
			{ participant: participantOf[other.user.id], amount: 100 }
		]);
		await admin.collection('expenses').update(created.id, { created_by: user.user.id });
		const token = user.pb.authStore.token;

		await deleteAccountNow(user);

		expect(await refreshStatus(sessionWithToken(token, user.user))).toBe(401);
		expect(
			(await fails(client().collection('users').authWithPassword(user.email, USER_PASSWORD))).status
		).toBe(400);
		expect(
			await admin
				.collection('user_group_prefs')
				.getFullList({ filter: admin.filter('user = {:u}', { u: user.user.id }) })
		).toEqual([]);
		expect((await admin.collection('expenses').getOne(created.id)).created_by).toBe('');
	});

	it('lets an unverified account delete itself', async () => {
		const user = await createUser(undefined, { verified: false });
		await deleteAccountNow(user);
		expect(await exists('users', user.user.id)).toBe(false);
	});

	it('is the only way: the collection API cannot delete an account', async () => {
		const user = await createUser();
		const failure = await fails(user.pb.collection('users').delete(user.user.id));
		expect([403, 404]).toContain(failure.status);
		expect(await exists('users', user.user.id)).toBe(true);
	});
});

describe('the grace period of a deleted account (bananasplit#103)', () => {
	const DAY = 24 * 60 * 60 * 1000;
	const dateValue = (ms: number) => new Date(ms).toISOString().replace('T', ' ');

	const schedule = (user: TestUser) =>
		user.pb.send<{ deleteAt: string }>('/api/bananasplit/account', {
			method: 'DELETE',
			body: { password: USER_PASSWORD }
		});
	const restore = (body: Record<string, unknown>) =>
		client().send('/api/bananasplit/account/restore', { method: 'POST', body });
	const signIn = (user: TestUser) =>
		client().collection('users').authWithPassword(user.email, USER_PASSWORD);

	it('only schedules the deletion: the account and its groups stay, sessions end', async () => {
		const user = await createUser();
		const other = await createUser();
		const { group } = await createGroup(user, [other]);
		const token = user.pb.authStore.token;
		const before = Date.now();

		const { deleteAt } = await schedule(user);

		expect(Math.abs(Date.parse(deleteAt.replace(' ', 'T')) - (before + 30 * DAY))).toBeLessThan(
			60_000
		);
		expect(await exists('users', user.user.id)).toBe(true);
		const admin = await adminClient();
		const after = await admin.collection('groups').getOne(group.id);
		expect(after.owner).toBe(user.user.id);
		expect(after.members).toContain(user.user.id);
		expect(await refreshStatus(sessionWithToken(token, user.user))).toBe(401);
	});

	it('refuses to sign in and names the date', async () => {
		const user = await createUser();
		const { deleteAt } = await schedule(user);

		const failure = await fails(signIn(user));

		expect(failure.status).toBe(403);
		expect(failure.data.account).toMatchObject({
			code: 'scheduledForDeletion',
			message: expect.stringContaining(deleteAt)
		});
	});

	it('mails a restore link that restores once and signs nobody in', async () => {
		const user = await createUser();
		await schedule(user);
		const mail = await waitForMail(
			(m) => m.to.includes(user.email) && /scheduled for deletion/.test(m.subject)
		);
		const token = tokenFromMail(mail, 'restore-account');

		await restore({ token });

		expect(await signIn(user).then((auth) => auth.record.id)).toBe(user.user.id);
		const again = await fails(restore({ token }));
		expect(again.status).toBe(400);
		expect(again.data.token.code).toBe('invalidToken');
	});

	it('restores with the email and password, and refuses a wrong one', async () => {
		const user = await createUser();
		await schedule(user);

		const wrong = await fails(restore({ email: user.email, password: 'not-the-password' }));
		expect(wrong.status).toBe(400);
		expect(wrong.data.password.code).toBe('wrongPassword');
		expect((await fails(restore({ email: uniqueEmail(), password: USER_PASSWORD }))).status).toBe(
			400
		);
		expect((await fails(signIn(user))).status).toBe(403);

		await restore({ email: user.email, password: USER_PASSWORD });

		await signIn(user);
		const admin = await adminClient();
		expect((await admin.collection('users').getOne(user.user.id)).delete_at).toBe('');
	});

	it('refuses a garbage or foreign token', async () => {
		const user = await createUser();
		const other = await createUser();
		await schedule(user);
		await schedule(other);
		const mine = tokenFromMail(
			await waitForMail(
				(m) => m.to.includes(user.email) && /scheduled for deletion/.test(m.subject)
			),
			'restore-account'
		);
		const [header, , signature] = mine.split('.');
		const forged = [header, mine.split('.')[1].replace(/.$/, 'A'), signature].join('.');

		for (const token of ['garbage', forged]) {
			expect((await fails(restore({ token }))).data.token.code).toBe('invalidToken');
		}
		expect((await fails(signIn(user))).status).toBe(403);
	});

	it('cannot be restored once the date has passed, even before the purge has run', async () => {
		const user = await createUser();
		await schedule(user);
		const admin = await adminClient();
		await admin
			.collection('users')
			.update(user.user.id, { delete_at: dateValue(Date.now() - 1000) });

		const failure = await fails(restore({ email: user.email, password: USER_PASSWORD }));

		expect(failure.status).toBe(409);
		expect(failure.data.account.code).toBe('expired');
	});

	it('restoring an account that is not scheduled changes nothing', async () => {
		const user = await createUser();
		await restore({ email: user.email, password: USER_PASSWORD });
		expect(await refreshStatus(user.pb)).toBe(200);
	});

	it('is purged only when due, and the purge leaves a restored account alone', async () => {
		const due = await createUser();
		const later = await createUser();
		const restored = await createUser();
		await Promise.all([schedule(due), schedule(later), schedule(restored)]);
		await restore({ email: restored.email, password: USER_PASSWORD });
		const admin = await adminClient();
		await admin
			.collection('users')
			.update(due.user.id, { delete_at: dateValue(Date.now() - 1000) });
		await admin.collection('users').update(restored.user.id, {
			delete_at: dateValue(Date.now() - 1000)
		});
		await admin.collection('users').update(restored.user.id, { delete_at: '' });

		await admin.send('/api/crons/purgeDeletedAccounts', { method: 'POST', requestKey: null });
		for (let i = 0; i < 100 && (await exists('users', due.user.id)); i++) {
			await new Promise((resolve) => setTimeout(resolve, 100));
		}

		expect(await exists('users', due.user.id)).toBe(false);
		expect(await exists('users', later.user.id)).toBe(true);
		expect(await exists('users', restored.user.id)).toBe(true);
	});

	it('is a registered cron job', async () => {
		const admin = await adminClient();
		const crons = (await admin.send('/api/crons', { method: 'GET' })) as { id: string }[];
		expect(crons.map((cron) => cron.id)).toContain('purgeDeletedAccounts');
	});

	it('cannot be set through the collection API', async () => {
		const user = await createUser();
		await user.pb
			.collection('users')
			.update(user.user.id, { delete_at: dateValue(Date.now() - 1000) })
			.catch(() => {});
		const admin = await adminClient();
		expect((await admin.collection('users').getOne(user.user.id)).delete_at).toBe('');
		expect(await refreshStatus(user.pb)).toBe(200);
	});
});

describe('POST /api/bananasplit/account/sign-out-everywhere', () => {
	it('ends every session but gives the calling device a fresh one', async () => {
		const user = await createUser();
		const phone = new PocketBase(pbUrl());
		await phone.collection('users').authWithPassword(user.email, USER_PASSWORD);
		const copied = sessionWithToken(user.pb.authStore.token, user.user);
		expect(await refreshStatus(phone)).toBe(200);

		const { token } = await signOutEverywhere(user.pb, USER_PASSWORD);

		expect(await refreshStatus(phone)).toBe(401);
		expect(await refreshStatus(copied)).toBe(401);
		expect(await refreshStatus(sessionWithToken(token, user.user))).toBe(200);
		const again = await client().collection('users').authWithPassword(user.email, USER_PASSWORD);
		expect(again.record.id).toBe(user.user.id);
	});

	it('refuses a wrong password and leaves every session alone', async () => {
		const user = await createUser();
		const failure = await fails(signOutEverywhere(user.pb, 'not-the-password'));
		expect(failure.status).toBe(400);
		expect(failure.data.password.code).toBe('wrongPassword');
		expect((await fails(signOutEverywhere(user.pb, undefined))).status).toBe(400);
		expect(await refreshStatus(user.pb)).toBe(200);
	});

	it('needs a session', async () => {
		expect((await fails(signOutEverywhere(client(), USER_PASSWORD))).status).toBe(401);
	});

	it('does not touch anyone else', async () => {
		const user = await createUser();
		const bystander = await createUser();
		await signOutEverywhere(user.pb, USER_PASSWORD);
		expect(await refreshStatus(bystander.pb)).toBe(200);
	});
});

describe('changing the password', () => {
	it('needs the current password, and ends the other sessions', async () => {
		const user = await createUser();
		const other = new PocketBase(pbUrl());
		await other.collection('users').authWithPassword(user.email, USER_PASSWORD);
		const next = 'a-new-password-123';

		const noOld = await fails(
			user.pb.collection('users').update(user.user.id, { password: next, passwordConfirm: next })
		);
		expect(noOld.data.oldPassword.code).toBe('validation_required');
		const wrongOld = await fails(
			user.pb
				.collection('users')
				.update(user.user.id, { oldPassword: 'wrong', password: next, passwordConfirm: next })
		);
		expect(wrongOld.status).toBe(400);
		expect(wrongOld.data.oldPassword).toBeTruthy();
		expect(await refreshStatus(other)).toBe(200);

		await user.pb
			.collection('users')
			.update(user.user.id, { oldPassword: USER_PASSWORD, password: next, passwordConfirm: next });

		expect(await refreshStatus(other)).toBe(401);
		expect(await refreshStatus(user.pb)).toBe(401);
		const fresh = client();
		await fresh.collection('users').authWithPassword(user.email, next);
		expect(await refreshStatus(fresh)).toBe(200);
	});

	it('rejects a new password that is too short', async () => {
		const user = await createUser();
		const failure = await fails(
			user.pb.collection('users').update(user.user.id, {
				oldPassword: USER_PASSWORD,
				password: 'short',
				passwordConfirm: 'short'
			})
		);
		expect(failure.data.password).toBeTruthy();
	});
});

describe('changing the email address', () => {
	it('mails the new address, and only a confirmation with the password applies it', async () => {
		const user = await createUser();
		const next = uniqueEmail('moved');

		expect(
			(await fails(user.pb.collection('users').update(user.user.id, { email: next }))).status
		).toBe(400);
		await user.pb.collection('users').requestEmailChange(next);
		const mail = await waitForMail((m) => m.to.includes(next) && /email address/i.test(m.subject));
		const token = tokenFromMail(mail, 'confirm-email-change');
		expect(await refreshStatus(user.pb)).toBe(200);

		const wrong = await fails(
			client().collection('users').confirmEmailChange(token, 'nope-nope-123')
		);
		expect(wrong.status).toBe(400);
		const admin = await adminClient();
		expect((await admin.collection('users').getOne(user.user.id)).email).toBe(user.email);

		await client().collection('users').confirmEmailChange(token, USER_PASSWORD);

		expect((await admin.collection('users').getOne(user.user.id)).email).toBe(next);
		expect(await refreshStatus(user.pb)).toBe(401);
		const auth = await client().collection('users').authWithPassword(next, USER_PASSWORD);
		expect(auth.record.id).toBe(user.user.id);
		expect(auth.record.verified).toBe(true);
		expect(
			(await fails(client().collection('users').authWithPassword(user.email, USER_PASSWORD))).status
		).toBe(400);
	});

	it('refuses an address that is already taken', async () => {
		const user = await createUser();
		const taken = await createUser();
		const failure = await fails(user.pb.collection('users').requestEmailChange(taken.email));
		expect(failure.status).toBe(400);
		expect(failure.data.newEmail).toBeTruthy();
	});

	it('refuses a token that is garbage', async () => {
		expect(
			(await fails(client().collection('users').confirmEmailChange('garbage', USER_PASSWORD)))
				.status
		).toBe(400);
	});
});
