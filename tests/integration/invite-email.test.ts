/// <reference types="node" />
import { ClientResponseError } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { createGroup, type TestUser } from './fixtures.js';
import {
	adminClient,
	APP_URL,
	createUser,
	mails,
	restartPocketBase,
	sql,
	uniqueEmail,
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

const invite = (user: TestUser, groupId: string, email: unknown) =>
	user.pb.send(`/api/bananasplit/invite-email/${groupId}`, { method: 'POST', body: { email } });

const mailsTo = (address: string) => mails().filter((mail) => mail.to.includes(address));

async function world() {
	const [owner, member, stranger] = [
		await createUser(undefined, { name: 'Olive' }),
		await createUser(undefined, { name: 'Max' }),
		await createUser()
	];
	const made = await createGroup(owner, [member], { name: 'Trip to Rome' });
	return { owner, member, stranger, ...made };
}

describe('POST /api/bananasplit/invite-email/{groupId}', () => {
	it('mails the invite link, with the inviter and the group, to a person without an account', async () => {
		const w = await world();
		const address = uniqueEmail('newcomer');

		await invite(w.member, w.group.id, address);

		const mail = await waitForMail((m) => m.to.includes(address));
		expect(mail.subject).toBe('Max invited you to Trip to Rome on bananasplit');
		expect(mail.body).toContain(
			`${APP_URL}/invite/${w.group.invite_key}?email=${encodeURIComponent(address)}`
		);
		expect(mail.body).toContain('Max');
		expect(mail.body).toContain('Trip to Rome');
		expect(mail.raw).toMatch(/text\/plain/);
		expect(mail.raw).toMatch(/text\/html/);
	});

	it('answers the same for an address that has an account, and sends the same mail', async () => {
		const w = await world();
		const known = await createUser();
		const unknown = uniqueEmail('nobody');

		const [a, b] = await Promise.all([
			invite(w.owner, w.group.id, known.email),
			invite(w.owner, w.group.id, unknown)
		]);

		expect(a).toEqual(b);
		const withAccount = await waitForMail((m) => m.to.includes(known.email));
		const withoutAccount = await waitForMail((m) => m.to.includes(unknown));
		expect(withAccount.subject).toBe(withoutAccount.subject);
	});

	it('sends nothing, and answers the same, when the address already belongs to a member', async () => {
		const w = await world();
		const before = mails().length;

		await invite(w.owner, w.group.id, w.member.email);
		await invite(w.owner, w.group.id, w.member.email.toUpperCase());

		expect(mails()).toHaveLength(before);
	});

	it('sends an address at most one mail a day per group, whatever its case', async () => {
		const w = await world();
		const other = await createGroup(w.owner, [], { name: 'Other trip' });
		const address = uniqueEmail('twice');

		await invite(w.owner, w.group.id, address);
		await invite(w.member, w.group.id, address.toUpperCase());
		expect(mailsTo(address)).toHaveLength(1);

		await invite(w.owner, other.group.id, address);
		expect(mailsTo(address)).toHaveLength(2);
	});

	it('caps what one user sends in a day', async () => {
		const w = await world();
		for (let i = 0; i < 20; i++) await invite(w.owner, w.group.id, uniqueEmail(`bulk${i}`));

		const failure = await fails(invite(w.owner, w.group.id, uniqueEmail('over')));

		expect(failure.status).toBe(429);
		expect(failure.data.limit.code).toBe('dailyLimit');
		await invite(w.member, w.group.id, uniqueEmail('other-sender'));
	});

	it('refuses a stranger, an unverified member, a group scheduled for deletion and a bad address', async () => {
		const w = await world();
		const admin = await adminClient();
		const address = uniqueEmail('nope');
		const before = mails().length;

		expect((await fails(invite(w.stranger, w.group.id, address))).status).toBe(404);
		const bad = await fails(invite(w.owner, w.group.id, 'not an address'));
		expect(bad.status).toBe(400);
		expect(bad.data.email.code).toBe('emailInvalid');
		expect((await fails(invite(w.owner, w.group.id, undefined))).status).toBe(400);
		expect((await fails(invite(w.owner, w.group.id, 'a@b.c\r\nBcc: x@y.z'))).status).toBe(400);

		await admin.collection('users').update(w.member.user.id, { verified: false });
		expect((await fails(invite(w.member, w.group.id, address))).status).toBe(403);

		await admin.collection('groups').update(w.group.id, { delete_at: '2030-01-01 00:00:00.000Z' });
		const locked = await fails(invite(w.owner, w.group.id, address));
		expect(locked.status).toBe(423);
		expect(mails()).toHaveLength(before);
	});

	it('writes the names as text, never as markup', async () => {
		const owner = await createUser(undefined, { name: '<script>alert(1)</script>' });
		const { group } = await createGroup(owner, [], { name: 'Fish & <b>Chips</b>' });
		const address = uniqueEmail('escaped');

		await invite(owner, group.id, address);

		const mail = await waitForMail((m) => m.to.includes(address));
		const html = mail.body.slice(mail.body.search(/Content-Type: text\/html/i));
		expect(html).not.toContain('<script>');
		expect(html).not.toContain('<b>Chips</b>');
		expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
		expect(html).toContain('Fish &amp; &lt;b&gt;Chips&lt;/b&gt;');
	});

	it('forgets old rows, and only those, in the purge job', async () => {
		const w = await world();
		await invite(w.owner, w.group.id, uniqueEmail('fresh'));
		await invite(w.owner, w.group.id, uniqueEmail('stale'));
		const admin = await adminClient();
		const [fresh, stale] = await admin
			.collection('invite_mails')
			.getFullList({ filter: admin.filter('group = {:g}', { g: w.group.id }), sort: '-created' });
		sql('UPDATE invite_mails SET created = ? WHERE id = ?', '2020-01-01 00:00:00.000Z', stale.id);

		await admin.send('/api/crons/purgeInviteMails', { method: 'POST', requestKey: null });
		for (let i = 0; i < 100; i++) {
			const left = await admin
				.collection('invite_mails')
				.getFullList({ filter: admin.filter('group = {:g}', { g: w.group.id }) });
			if (!left.some((row) => row.id === stale.id)) {
				expect(left.map((row) => row.id)).toEqual([fresh.id]);
				return;
			}
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		throw new Error('the purge job did not run');
	});

	it('keeps no address, only a hash', async () => {
		const w = await world();
		const address = uniqueEmail('private');
		await invite(w.owner, w.group.id, address);
		const admin = await adminClient();
		const rows = await admin.collection('invite_mails').getFullList();
		expect(JSON.stringify(rows)).not.toContain(address);
	});
});

describe('without SMTP', () => {
	it('is off: the config says so and the route refuses', async () => {
		await restartPocketBase({ SMTP_HOST: '' });
		const config = await fetch(`${(await adminClient()).baseURL}/api/bananasplit/config`).then(
			(res) => res.json()
		);
		expect(config.enableInviteEmail).toBe(false);

		const w = await world();
		const failure = await fails(invite(w.owner, w.group.id, uniqueEmail('off')));
		expect(failure.status).toBe(403);
	});

	it('is on when SMTP is set up', async () => {
		await restartPocketBase();
		const config = await fetch(`${(await adminClient()).baseURL}/api/bananasplit/config`).then(
			(res) => res.json()
		);
		expect(config.enableInviteEmail).toBe(true);
	});
});
