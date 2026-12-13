/// <reference types="node" />
import { ClientResponseError } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import {
	adminClient,
	client,
	createUser,
	mails,
	restartPocketBase,
	uniqueEmail,
	USER_PASSWORD
} from './harness.js';

const config = async () =>
	(await fetch(`${(await adminClient()).baseURL}/api/bananasplit/config`).then((res) =>
		res.json()
	)) as { requireEmailVerification: boolean };

async function signUp() {
	const email = uniqueEmail('signup');
	const pb = client();
	const created = await pb.collection('users').create({
		email,
		password: USER_PASSWORD,
		passwordConfirm: USER_PASSWORD,
		name: 'Signed Up'
	});
	const auth = await pb.collection('users').authWithPassword(email, USER_PASSWORD);
	return { pb, email, created, auth };
}

const status = async (promise: Promise<unknown>) =>
	promise.then(
		() => 200,
		(err: ClientResponseError) => err.status
	);

describe('with verification required (the default)', () => {
	it('starts a sign-up unverified, and custom routes refuse it', async () => {
		await restartPocketBase();
		expect((await config()).requireEmailVerification).toBe(true);

		const { pb, auth } = await signUp();

		expect(auth.record.verified).toBe(false);
		expect(await status(pb.send('/api/bananasplit/me', {}))).toBe(403);
	});

	it('treats anything but false, no, 0 or off as on', async () => {
		for (const value of ['', 'true', 'maybe', 'disabled']) {
			await restartPocketBase({ REQUIRE_EMAIL_VERIFICATION: value });
			expect((await config()).requireEmailVerification, value).toBe(true);
		}
	});
});

describe('with REQUIRE_EMAIL_VERIFICATION off', () => {
	it('starts a sign-up verified, usable everywhere, and mails nothing', async () => {
		await restartPocketBase({ REQUIRE_EMAIL_VERIFICATION: 'false' });
		expect((await config()).requireEmailVerification).toBe(false);
		const before = mails().length;

		const { pb, auth, email } = await signUp();

		expect(auth.record.verified).toBe(true);
		expect(await status(pb.send('/api/bananasplit/me', {}))).toBe(200);
		const group = await pb.collection('groups').create({
			name: 'Straight in',
			currency: '$',
			owner: auth.record.id,
			members: [auth.record.id]
		});
		expect(group.id).toBeTruthy();
		expect(
			mails()
				.slice(before)
				.filter((mail) => mail.to.includes(email))
		).toEqual([]);
	});

	it('verifies the accounts that signed up while it was on, and keeps them verified after', async () => {
		await restartPocketBase();
		const waiting = await createUser(undefined, { verified: false });
		expect(waiting.user.verified).toBe(false);
		expect(await status(waiting.pb.send('/api/bananasplit/me', {}))).toBe(403);

		await restartPocketBase({ REQUIRE_EMAIL_VERIFICATION: 'false' }, [], { keepData: true });
		const off = await client().collection('users').authWithPassword(waiting.email, USER_PASSWORD);
		expect(off.record.verified).toBe(true);
		expect(await status(client().send('/api/bananasplit/me', {}))).toBe(401);

		await restartPocketBase({}, [], { keepData: true });
		const on = client();
		const auth = await on.collection('users').authWithPassword(waiting.email, USER_PASSWORD);
		expect(auth.record.verified).toBe(true);
		expect(await status(on.send('/api/bananasplit/me', {}))).toBe(200);

		const later = await signUp();
		expect(later.auth.record.verified).toBe(false);
	});
});
