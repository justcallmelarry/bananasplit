export const REPOSITORY_URL = 'https://github.com/justcallmelarry/bananasplit';

export type FeatureKey =
	'split' | 'settle' | 'offline' | 'currency' | 'recurring' | 'receipt' | 'invite';

export type Feature = { key: FeatureKey; title: string; body: string };

/** The landing page's copy in one place, ready to move into message files (bananasplit#23). */
export const landing = {
	metaTitle: 'bananasplit: share expenses with friends and family',
	metaDescription:
		'Keep track of who paid and who owes what on trips, in flats and at dinners. Split any way, settle up with the fewest payments, and keep working offline.',
	hero: {
		title: 'Share expenses with friends and family',
		description:
			'bananasplit keeps track of who paid for what and who owes whom, so a trip, a flat or a dinner ends with one simple settle-up. Free, open source, and it keeps working when the connection does not.'
	},
	actions: {
		signIn: 'Sign in',
		createAccount: 'Create account',
		openGroups: 'Open your groups',
		source: 'Source on GitHub'
	},
	featuresTitle: 'Everything a shared budget needs',
	features: [
		{
			key: 'split',
			title: 'Split any way',
			body: 'Evenly, by shares, by percentage or by exact amounts. Every cent is accounted for, so the totals always add up.'
		},
		{
			key: 'settle',
			title: 'Balances and settle-up',
			body: 'See who is owed and who owes, and get a short list of payments that squares everyone up.'
		},
		{
			key: 'offline',
			title: 'Works offline',
			body: 'Add expenses on a train or in a cabin. Your changes wait on the device and sync when you are back online.'
		},
		{
			key: 'currency',
			title: 'Many currencies',
			body: 'Enter an expense in the currency you paid in and keep the group’s balances in one.'
		},
		{
			key: 'recurring',
			title: 'Recurring expenses',
			body: 'Rent, subscriptions and the weekly shop add themselves, and you can pause or stop them at any time.'
		},
		{
			key: 'receipt',
			title: 'Scan a receipt',
			body: 'Photograph a receipt and bananasplit fills in the expense for you to check.'
		},
		{
			key: 'invite',
			title: 'Invite your friends',
			body: 'Share a link or a QR code. Friends join with their own account, and nothing is lost if someone leaves.'
		}
	] satisfies Feature[],
	stepsTitle: 'How it works',
	steps: [
		{ title: 'Create a group', body: 'Name it and add the people who share costs.' },
		{ title: 'Add expenses', body: 'Say who paid and how it is split. It takes a few taps.' },
		{ title: 'Settle up', body: 'Pay back the suggested amounts and start fresh.' }
	],
	closing: {
		title: 'Split the bill, not the friendship',
		description: 'Start a group in a minute. No credit card, no ads.'
	},
	footer: {
		about: 'bananasplit is open source and can be hosted by anyone.'
	}
};
