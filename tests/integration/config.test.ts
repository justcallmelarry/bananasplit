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
	enableInviteEmail: true,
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
				enableInviteEmail: true,
				requireEmailVerification: true,
				defaultCurrencyCode: 'EUR'
			});
		});

		it('never leaks secrets', async () => {
			const text = await (await fetch(`${pbUrl()}/api/bananasplit/config`)).text();
			for (const secret of Object.values(SECRETS)) expect(text).not.toContain(secret);
		});
	});

	describe('with invalid values', () => {
		beforeAll(async () => {
			await restartPocketBase({
				ENABLE_EXPENSE_DOCUMENTS: '   ',
				ENABLE_GROUP_DELETION: '   ',
				DEFAULT_CURRENCY_CODE: 'euros'
			});
		});

		it('treats them as unset', async () => {
			expect((await getConfig()).body).toEqual(DEFAULTS);
		});
	});
});
