import { beforeAll, describe, expect, it } from 'vitest';
import { pbUrl, restartPocketBase } from './harness.js';

async function getConfig() {
	const res = await fetch(`${pbUrl()}/api/bananasplit/config`);
	expect(res.status).toBe(200);
	return { body: await res.json() };
}

const DEFAULTS = {
	enableExpenseDocuments: false,
	enableReceiptExtract: false,
	enableCategoryExtract: false,
	enableGroupDeletion: false,
	groupDeletionGraceDays: 30,
	expenseDeletionGraceDays: 30,
	enableInviteEmail: true,
	pushPublicKey: '',
	setupPending: false,
	requireEmailVerification: true,
	defaultCurrencyCode: 'USD'
};

describe('GET /api/bananasplit/config', () => {
	it('is public and returns safe defaults without env vars', async () => {
		await restartPocketBase({ ENABLE_EXPENSE_DOCUMENTS: '' });
		expect((await getConfig()).body).toEqual(DEFAULTS);
	});

	describe('with env vars', () => {
		const SECRETS = {
			OPENAI_API_KEY: 'sk-secret-openai',
			SMTP_PASSWORD: 'secret-smtp-password',
			SMTP_USERNAME: 'secret-smtp-user'
		};

		beforeAll(async () => {
			await restartPocketBase({
				...SECRETS,
				ENABLE_EXPENSE_DOCUMENTS: ' Yes\r',
				ENABLE_RECEIPT_EXTRACT: 'on',
				ENABLE_CATEGORY_EXTRACT: 'nope',
				ENABLE_GROUP_DELETION: '1',
				EXPENSE_DELETION_GRACE_DAYS: ' 7 ',
				DEFAULT_CURRENCY_CODE: ' eur '
			});
		});

		it('reflects flags and currency', async () => {
			expect((await getConfig()).body).toEqual({
				enableExpenseDocuments: true,
				enableReceiptExtract: true,
				enableCategoryExtract: false,
				enableGroupDeletion: true,
				groupDeletionGraceDays: 30,
				expenseDeletionGraceDays: 7,
				enableInviteEmail: true,
				pushPublicKey: '',
				setupPending: false,
				requireEmailVerification: true,
				defaultCurrencyCode: 'EUR'
			});
		});

		it('never leaks secrets', async () => {
			const text = await (await fetch(`${pbUrl()}/api/bananasplit/config`)).text();
			for (const secret of Object.values(SECRETS)) expect(text).not.toContain(secret);
		});
	});

	describe('setupPending', () => {
		it('is true until a superuser exists', async () => {
			await restartPocketBase({}, [], { createSuperuser: false });
			expect((await getConfig()).body.setupPending).toBe(true);

			await restartPocketBase();
			expect((await getConfig()).body.setupPending).toBe(false);
		});
	});

	describe('web push', () => {
		it('gives out the public key only when the helper, its secret and the key are all set', async () => {
			const helper = {
				PUSH_SERVICE_URL: 'http://push.internal:8080',
				PUSH_SERVICE_SECRET: 'push-secret'
			};

			await restartPocketBase({ ...helper });
			expect((await getConfig()).body.pushPublicKey).toBe('');

			await restartPocketBase({
				PUSH_SERVICE_URL: helper.PUSH_SERVICE_URL,
				VAPID_PUBLIC_KEY: 'BKey'
			});
			expect((await getConfig()).body.pushPublicKey).toBe('');

			await restartPocketBase({ ...helper, VAPID_PUBLIC_KEY: ' BKey ' });
			const { body } = await getConfig();
			expect(body.pushPublicKey).toBe('BKey');
			expect(JSON.stringify(body)).not.toContain(helper.PUSH_SERVICE_SECRET);
			expect(JSON.stringify(body)).not.toContain('push.internal');
		});
	});

	describe('with invalid values', () => {
		beforeAll(async () => {
			await restartPocketBase({
				ENABLE_EXPENSE_DOCUMENTS: '   ',
				ENABLE_GROUP_DELETION: '   ',
				EXPENSE_DELETION_GRACE_DAYS: '0',
				DEFAULT_CURRENCY_CODE: 'euros'
			});
		});

		it('treats them as unset', async () => {
			expect((await getConfig()).body).toEqual(DEFAULTS);
		});
	});
});
