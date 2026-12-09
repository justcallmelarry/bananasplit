import { describe, expect, it } from 'vitest';
import { adminClient, client, createUser, pbUrl, uniqueEmail } from './harness.js';

describe('PocketBase harness', () => {
	it('starts each test file with an empty database', async () => {
		const admin = await adminClient();
		const users = await admin.collection('users').getList(1, 1);
		expect(users.totalItems).toBe(0);
	});

	it('serves the health endpoint', async () => {
		const res = await fetch(`${pbUrl()}/api/health`);
		expect(res.status).toBe(200);
	});

	it('lets a user register and sign in', async () => {
		const pb = client();
		const email = uniqueEmail('register');
		const password = 'register-password-123';
		await pb.collection('users').create({ email, password, passwordConfirm: password });

		const auth = await pb.collection('users').authWithPassword(email, password);
		expect(auth.record.email).toBe(email);
		expect(pb.authStore.isValid).toBe(true);
	});

	it('creates verified, signed-in users for tests', async () => {
		const { pb, user } = await createUser();
		expect(user.verified).toBe(true);
		const me = await pb.collection('users').getOne(user.id);
		expect(me.id).toBe(user.id);
	});
});
