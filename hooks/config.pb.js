/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Public on purpose: the sign-in page needs the defaults. Never add secrets here.
routerAdd('GET', '/api/bananasplit/config', (e) => {
	const { emailVerificationRequired, getEnv, parseBool } = require(`${__hooks}/lib/env.js`);
	const { graceDays } = require(`${__hooks}/lib/group-deletion.js`);
	const { inviteEmailEnabled } = require(`${__hooks}/lib/invite-email.js`);
	const { publicKey: pushPublicKey } = require(`${__hooks}/lib/push.js`);
	const { receiptExtractEnabled } = require(`${__hooks}/lib/receipt.js`);

	const currency = (getEnv('DEFAULT_CURRENCY_CODE') || '').toUpperCase();

	return e.json(200, {
		enableExpenseDocuments: parseBool(getEnv('ENABLE_EXPENSE_DOCUMENTS')),
		enableReceiptExtract: receiptExtractEnabled(),
		enableCategoryExtract: parseBool(getEnv('ENABLE_CATEGORY_EXTRACT')),
		enableGroupDeletion: parseBool(getEnv('ENABLE_GROUP_DELETION')),
		groupDeletionGraceDays: graceDays(),
		enableInviteEmail: inviteEmailEnabled(e.app),
		pushPublicKey: pushPublicKey(),
		requireEmailVerification: emailVerificationRequired(),
		defaultCurrencyCode: /^[A-Z]{3}$/.test(currency) ? currency : 'USD'
	});
});
