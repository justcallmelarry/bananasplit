/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import {
	adminClient,
	client,
	createUser,
	mails,
	restartPocketBase,
	USER_PASSWORD
} from './harness.js';

async function signInFrom(email: string, userAgent: string) {
	await client()
		.collection('users')
		.authWithPassword(email, USER_PASSWORD, {
			headers: { 'User-Agent': userAgent }
		});
}

async function alertEnabled() {
	const admin = await adminClient();
	return (await admin.collections.getOne('users')).authAlert.enabled as boolean;
}

/** The origins remembered for the users collection (a superuser signing in has its own). */
async function origins() {
	const admin = await adminClient();
	const users = await admin.collections.getOne('users');
	return admin.collection('_authOrigins').getFullList({
		filter: admin.filter('collectionRef = {:id}', { id: users.id })
	});
}

const alertMails = (email: string) =>
	mails().filter((mail) => mail.to.includes(email) && mail.subject.includes('New sign-in'));

describe('the new sign-in alert (bananasplit#154)', () => {
	it('is off by default: no mail and no remembered origin for a sign-in from somewhere new', async () => {
		await restartPocketBase();
		expect(await alertEnabled()).toBe(false);

		const { email } = await createUser();
		await signInFrom(email, 'First browser');
		await signInFrom(email, 'Second browser');

		expect(alertMails(email)).toEqual([]);
		expect(await origins()).toEqual([]);
	});

	it('is on with ENABLE_NEW_SIGNIN_ALERT, on a fresh database, and mails in the shared layout', async () => {
		await restartPocketBase({ ENABLE_NEW_SIGNIN_ALERT: 'true' });
		expect(await alertEnabled()).toBe(true);

		const { email } = await createUser();
		await signInFrom(email, 'Another browser');

		const [mail] = alertMails(email);
		expect(mail).toBeDefined();
		expect(mail.body).toContain('bananasplit');
		expect(await origins()).not.toEqual([]);
	});

	it('follows the variable on every start and forgets the origins when turned off', async () => {
		await restartPocketBase({ ENABLE_NEW_SIGNIN_ALERT: 'yes' });
		const { email } = await createUser();
		await signInFrom(email, 'Some browser');
		expect(await origins()).not.toEqual([]);

		await restartPocketBase({ ENABLE_NEW_SIGNIN_ALERT: 'no' }, [], { keepData: true });
		expect(await alertEnabled()).toBe(false);
		expect(await origins()).toEqual([]);

		await restartPocketBase({}, [], { keepData: true });
		expect(await alertEnabled()).toBe(false);

		await restartPocketBase({ ENABLE_NEW_SIGNIN_ALERT: 'on' }, [], { keepData: true });
		expect(await alertEnabled()).toBe(true);
	});
});
