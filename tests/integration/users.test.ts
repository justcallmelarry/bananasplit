import { ClientResponseError } from 'pocketbase';
import { beforeAll, describe, expect, it } from 'vitest';
import {
	APP_URL,
	adminClient,
	client,
	createUser,
	restartPocketBase,
	setRateLimitBypass,
	tokenFromMail,
	uniqueEmail,
	USER_PASSWORD,
	waitForMail
} from './harness.js';

const PASSWORD = 'correct-horse-battery';

async function register(fields: Record<string, unknown> = {}) {
	const pb = client();
	const email = uniqueEmail('reg');
	const record = await pb
		.collection('users')
		.create({ email, password: PASSWORD, passwordConfirm: PASSWORD, ...fields });
	return { pb, email, record };
}

async function status(promise: Promise<unknown>): Promise<number> {
	try {
		await promise;
		return 200;
	} catch (err) {
		if (err instanceof ClientResponseError) return err.status;
		throw err;
	}
}

describe('users: registration and verification', () => {
	it('registers unverified users and verifies them with the mailed token', async () => {
		const { pb, email, record } = await register();
		expect(record.verified).toBe(false);

		await pb.collection('users').requestVerification(email);
		const mail = await waitForMail((m) => m.to.includes(email) && /Verify/.test(m.subject));
		expect(mail.subject).toBe('Verify your bananasplit email');
		// hooks/mail.pb.js puts the template in the shared layout and adds a text part.
		expect(mail.body).toMatch(/<!doctype html>/i);
		expect(mail.body).toContain('<a class="btn" style=');
		expect(mail.raw).toMatch(/text\/plain/);
		expect(mail.body).toMatch(new RegExp(`Verify email: ${APP_URL}/confirm-verification/`));
		const token = tokenFromMail(mail, 'confirm-verification');

		await pb.collection('users').confirmVerification(token);
		const auth = await pb.collection('users').authWithPassword(email, PASSWORD);
		expect(auth.record.verified).toBe(true);
	});

	// The register page maps this to a field error on email (bananasplit#14).
	it('reports a duplicate email as validation_not_unique on the email field', async () => {
		const { email } = await register();
		const err = await client()
			.collection('users')
			.create({ email, password: PASSWORD, passwordConfirm: PASSWORD, name: 'Again' })
			.catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ClientResponseError);
		expect((err as ClientResponseError).status).toBe(400);
		expect((err as ClientResponseError).response.data).toEqual({
			email: expect.objectContaining({ code: 'validation_not_unique' })
		});
	});

	it('lets an unverified user sign in, so the app can send them to /verify-email', async () => {
		const { email } = await register();
		const auth = await client().collection('users').authWithPassword(email, PASSWORD);
		expect(auth.record.verified).toBe(false);
	});

	// The sign-in page shows one generic message for both (bananasplit#15).
	it('answers a wrong password and an unknown email with the same 400', async () => {
		const { email } = await register();
		const attempt = (identity: string, password: string) =>
			client()
				.collection('users')
				.authWithPassword(identity, password)
				.then(
					() => null,
					(err: ClientResponseError) => ({ status: err.status, message: err.response.message })
				);
		const wrongPassword = await attempt(email, 'not-the-password');
		const unknownEmail = await attempt(uniqueEmail(), PASSWORD);
		expect(wrongPassword).toEqual({ status: 400, message: expect.any(String) });
		expect(unknownEmail).toEqual(wrongPassword);
	});

	it('rejects passwords shorter than 8 or longer than 71 characters', async () => {
		const pb = client();
		for (const password of ['short', 'x'.repeat(72)]) {
			const code = await status(
				pb.collection('users').create({ email: uniqueEmail(), password, passwordConfirm: password })
			);
			expect(code).toBe(400);
		}
	});

	it('defaults name to the email local part and keeps the email hidden', async () => {
		const { record, email } = await register();
		expect(record.name).toBe(email.split('@')[0]);
		expect(record.emailVisibility).toBe(false);
		expect(record.currency_display).toBe('symbol');
	});

	it('writes dates as YYYY-MM-DD for a new account unless it chose otherwise', async () => {
		const { record } = await register();
		expect(record).toMatchObject({ date_short: 'iso', date_long: 'iso' });

		const chosen = await register({ date_short: 'dmy', date_long: 'mdy' });
		expect(chosen.record).toMatchObject({ date_short: 'dmy', date_long: 'mdy' });
	});

	it('keeps a provided name and limits it to 50 characters', async () => {
		const { record } = await register({ name: 'Banana Fan' });
		expect(record.name).toBe('Banana Fan');
		expect(await status(register({ name: 'x'.repeat(51) }))).toBe(400);
	});

	it('does not let clients set verified on create', async () => {
		expect(await status(register({ verified: true }))).toBe(400);
	});
});

describe('users: access rules', () => {
	it('hides other users from list and view', async () => {
		const alice = await createUser();
		const bob = await createUser();

		const list = await alice.pb.collection('users').getFullList();
		expect(list.map((u) => u.id)).toEqual([alice.user.id]);
		expect(await status(alice.pb.collection('users').getOne(bob.user.id))).toBe(404);
		expect(await status(client().collection('users').getList())).toBe(200);
		expect((await client().collection('users').getList()).totalItems).toBe(0);
	});

	it('stores the date formats, ISO by default, and refuses unknown ones', async () => {
		const alice = await createUser();
		expect(alice.user).toMatchObject({ date_short: 'iso', date_long: 'iso' });

		const updated = await alice.pb
			.collection('users')
			.update(alice.user.id, { date_short: 'iso', date_long: 'dmy' });
		expect(updated).toMatchObject({ date_short: 'iso', date_long: 'dmy' });

		const cleared = await alice.pb
			.collection('users')
			.update(alice.user.id, { date_short: '', date_long: '' });
		expect(cleared).toMatchObject({ date_short: '', date_long: '' });

		for (const body of [{ date_short: 'yyyy' }, { date_long: 'dmy-dot' }]) {
			expect(await status(alice.pb.collection('users').update(alice.user.id, body))).toBe(400);
		}
	});

	it('lets users update their own preferences but not other users', async () => {
		const alice = await createUser();
		const bob = await createUser();

		const updated = await alice.pb
			.collection('users')
			.update(alice.user.id, { format_locale: 'en-GB', currency_display: 'code', locale: 'fi' });
		expect(updated).toMatchObject({
			format_locale: 'en-GB',
			currency_display: 'code',
			locale: 'fi'
		});

		expect(
			await status(
				alice.pb.collection('users').update(alice.user.id, { format_locale: 'not a tag' })
			)
		).toBe(400);
		expect(await status(alice.pb.collection('users').update(alice.user.id, { name: '' }))).toBe(
			400
		);
		expect(await status(alice.pb.collection('users').update(bob.user.id, { name: 'pwned' }))).toBe(
			404
		);
	});
});

describe('users: email templates link to the SPA', () => {
	it('sends a password reset link that resets the password', async () => {
		const { email } = await createUser();
		const pb = client();
		await pb.collection('users').requestPasswordReset(email);
		const mail = await waitForMail((m) => m.to.includes(email) && /Reset/.test(m.subject));
		expect(mail.subject).toBe('Reset your bananasplit password');
		const token = tokenFromMail(mail, 'confirm-password-reset');

		await pb
			.collection('users')
			.confirmPasswordReset(token, 'brand-new-password', 'brand-new-password');
		await pb.collection('users').authWithPassword(email, 'brand-new-password');
		expect(pb.authStore.isValid).toBe(true);
	});

	it('ends the old password and every old session, and the link works once', async () => {
		const { email, pb: oldSession } = await createUser();
		const pb = client();
		await pb.collection('users').requestPasswordReset(email);
		const mail = await waitForMail((m) => m.to.includes(email) && /Reset/.test(m.subject));
		const token = tokenFromMail(mail, 'confirm-password-reset');
		await pb
			.collection('users')
			.confirmPasswordReset(token, 'second-password-1', 'second-password-1');

		expect(await status(client().collection('users').authWithPassword(email, USER_PASSWORD))).toBe(
			400
		);
		await client().collection('users').authWithPassword(email, 'second-password-1');
		expect(await status(oldSession.collection('users').authRefresh())).toBe(401);

		const again = await client()
			.collection('users')
			.confirmPasswordReset(token, 'third-password-1', 'third-password-1')
			.catch((err: ClientResponseError) => err);
		expect(again).toBeInstanceOf(ClientResponseError);
		expect((again as ClientResponseError).status).toBe(400);
		expect((again as ClientResponseError).response.data.token).toBeTruthy();
	});

	it('answers a reset request the same for an address with no account', async () => {
		const known = await createUser();
		const ask = (email: string) =>
			client().send('/api/collections/users/request-password-reset', {
				method: 'POST',
				body: { email }
			});
		expect(await status(ask(known.email))).toBe(200);
		expect(await status(ask(uniqueEmail('ghost')))).toBe(200);
	});

	it('sends an email change link to the new address', async () => {
		const { pb } = await createUser();
		const newEmail = uniqueEmail('changed');
		await pb.collection('users').requestEmailChange(newEmail);
		const mail = await waitForMail((m) => m.to.includes(newEmail));
		expect(mail.subject).toBe('Confirm your new bananasplit email address');
		expect(tokenFromMail(mail, 'confirm-email-change')).toBeTruthy();
	});
});

describe('settings applied from env on boot', () => {
	it('uses APP_URL and SMTP_* from the environment', async () => {
		const settings = await (await adminClient()).settings.getAll();
		expect(settings.meta.appURL).toBe(APP_URL);
		expect(settings.meta.appName).toBe('bananasplit');
		expect(settings.meta.senderAddress).toBe('noreply@test.local');
		expect(settings.smtp.enabled).toBe(true);
		expect(settings.smtp.host).toBe('127.0.0.1');
	});

	it('enables rate limiting for auth endpoints', async () => {
		const settings = await (await adminClient()).settings.getAll();
		expect(settings.rateLimits.enabled).toBe(true);
		const labels = settings.rateLimits.rules.map((r: { label: string }) => r.label);
		expect(labels).toEqual(expect.arrayContaining(['*:auth', '*:requestPasswordReset']));

		await setRateLimitBypass(false);
		try {
			const pb = client();
			const codes: number[] = [];
			for (let i = 0; i < 12; i++) {
				codes.push(await status(pb.collection('users').authWithPassword('nobody@test.local', 'x')));
			}
			expect(codes).toContain(429);
		} finally {
			await setRateLimitBypass(true);
		}
	});

	it('defaults the users auth token to 30 days', async () => {
		const users = await (await adminClient()).collections.getOne('users');
		expect(users.authToken.duration).toBe(30 * 86400);
	});

	describe('with AUTH_TOKEN_DAYS', () => {
		beforeAll(async () => {
			await restartPocketBase({ AUTH_TOKEN_DAYS: '7' });
		});

		it('overrides the auth token lifetime', async () => {
			const users = await (await adminClient()).collections.getOne('users');
			expect(users.authToken.duration).toBe(7 * 86400);
		});
	});
});
