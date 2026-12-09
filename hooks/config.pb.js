/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Public on purpose: the sign-in page needs analytics and defaults. Never add secrets here.
routerAdd('GET', '/api/bananasplit/config', (e) => {
	const { getEnv, parseBool, parseList } = require(`${__hooks}/lib/env.js`);

	const currency = (getEnv('DEFAULT_CURRENCY_CODE') || '').toUpperCase();
	const providers = parseList(getEnv('ANALYTICS_PROVIDER')).filter((id) => {
		if (id === 'console') return true;
		if (id === 'plausible') return !!getEnv('PLAUSIBLE_DOMAIN');
		if (id === 'umami') return !!getEnv('UMAMI_WEBSITE_ID');
		return false;
	});

	const analytics = {};
	if (providers.includes('plausible')) {
		analytics.plausible = {
			domain: getEnv('PLAUSIBLE_DOMAIN'),
			host: getEnv('PLAUSIBLE_HOST') || null,
			scriptUrl: getEnv('PLAUSIBLE_SCRIPT_URL') || null,
			apiUrl: getEnv('PLAUSIBLE_API_URL') || null
		};
	}
	if (providers.includes('umami')) {
		analytics.umami = {
			websiteId: getEnv('UMAMI_WEBSITE_ID'),
			scriptUrl: getEnv('UMAMI_SCRIPT_URL') || null,
			hostUrl: getEnv('UMAMI_HOST_URL') || null
		};
	}

	return e.json(200, {
		enableExpenseDocuments: parseBool(getEnv('ENABLE_EXPENSE_DOCUMENTS')),
		enableReceiptExtract: parseBool(getEnv('ENABLE_RECEIPT_EXTRACT')),
		enableCategoryExtract: parseBool(getEnv('ENABLE_CATEGORY_EXTRACT')),
		enableGroupDeletion: parseBool(getEnv('ENABLE_GROUP_DELETION')),
		defaultCurrencyCode: /^[A-Z]{3}$/.test(currency) ? currency : 'USD',
		analyticsProviders: providers,
		analytics
	});
});
