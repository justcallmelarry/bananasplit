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
	defaultCurrencyCode: 'USD',
	analyticsProviders: [],
	analytics: {}
};

describe('GET /api/bananasplit/config', () => {
	it('is public and returns safe defaults without env vars', async () => {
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
				DEFAULT_CURRENCY_CODE: ' eur ',
				ANALYTICS_PROVIDER: 'plausible, umami,console,plausible,,bogus',
				PLAUSIBLE_DOMAIN: 'split.example.com',
				PLAUSIBLE_SCRIPT_URL: 'https://p.example.com/script.js',
				UMAMI_WEBSITE_ID: ''
			});
		});

		it('reflects flags, currency and analytics', async () => {
			expect((await getConfig()).body).toEqual({
				enableExpenseDocuments: true,
				enableReceiptExtract: true,
				enableCategoryExtract: false,
				enableGroupDeletion: true,
				defaultCurrencyCode: 'EUR',
				analyticsProviders: ['plausible', 'console'],
				analytics: {
					plausible: {
						domain: 'split.example.com',
						host: null,
						scriptUrl: 'https://p.example.com/script.js',
						apiUrl: null
					}
				}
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
				ENABLE_GROUP_DELETION: '   ',
				DEFAULT_CURRENCY_CODE: 'euros',
				ANALYTICS_PROVIDER: ' , '
			});
		});

		it('treats them as unset', async () => {
			expect((await getConfig()).body).toEqual(DEFAULTS);
		});
	});
});
