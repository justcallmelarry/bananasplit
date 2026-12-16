import { mkdirSync } from 'node:fs';
import type { Page } from '@playwright/test';
import {
	claimParticipant,
	createExpense,
	createGroup,
	createUser,
	dateOffset,
	type TestGroup,
	type TestUser,
	updateExpense
} from './api.js';
import { expect, test } from './fixtures.js';

// Not a test: `npm run screenshots` runs it to retake the pictures in README.md.
test.skip(!process.env.SCREENSHOTS, 'run with npm run screenshots');

const OUT = 'docs/screenshots';
const SCHEMES = ['light', 'dark'] as const;

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

async function seed() {
	const ada = await createUser({ name: 'Ada' });
	const trip = await createGroup(ada, {
		name: 'Lisbon trip',
		participants: ['Ada', 'Bo', 'Cy', 'Dee']
	});
	const id = (name: string) => trip.participants.find((p) => p.name === name)!.id;
	const all = ['Ada', 'Bo', 'Cy', 'Dee'].map(id);
	const add = (
		title: string,
		amount: number,
		payer: string,
		daysAgo: number,
		category: string,
		paidFor = all
	) =>
		createExpense(ada, trip, {
			title,
			amount,
			paidBy: id(payer),
			paidFor,
			expenseDate: dateOffset(daysAgo),
			category
		});
	await add('Flights', 56800, 'Ada', 12, 'transportation.plane');
	await add('Apartment in Alfama', 72000, 'Bo', 11, 'transportation.hotel');
	await add('Groceries', 6240, 'Cy', 9, 'food-and-drink.groceries');
	const dinner = {
		title: 'Dinner',
		amount: 18450,
		paidBy: id('Dee'),
		paidFor: all,
		expenseDate: dateOffset(8),
		category: 'food-and-drink.dining-out'
	};
	const { id: dinnerId } = await createExpense(ada, trip, dinner);
	await add('Tram 28 tickets', 1760, 'Ada', 7, 'transportation.bus-train', [id('Ada'), id('Bo')]);
	await add('Pastéis de nata', 1480, 'Bo', 6, 'food-and-drink.food-and-drink');
	await add('Rental car', 21900, 'Cy', 4, 'transportation.car');
	await add('Fuel', 5320, 'Ada', 3, 'transportation.gas-fuel');
	await add('Concert tickets', 9600, 'Dee', 1, 'entertainment.music');

	// Two other people edit the dinner, so its page has a history to show.
	const bo = await createUser({ name: 'Bo' });
	await claimParticipant(bo, trip, id('Bo'));
	const dee = await createUser({ name: 'Dee' });
	await claimParticipant(dee, trip, id('Dee'));
	const renamed = { ...dinner, title: 'Dinner at Taberna' };
	await updateExpense(bo, trip, dinnerId, renamed);
	await updateExpense(dee, trip, dinnerId, {
		...renamed,
		amount: 19650,
		notes: 'Includes the tip'
	});

	const flat = await createGroup(ada, { name: 'Flat 4B', participants: ['Ada', 'Eli', 'Fay'] });
	const flatId = (name: string) => flat.participants.find((p) => p.name === name)!.id;
	const flatAll = ['Ada', 'Eli', 'Fay'].map(flatId);
	const addFlat = (title: string, amount: number, payer: string, daysAgo: number, key: string) =>
		createExpense(ada, flat, {
			title,
			amount,
			paidBy: flatId(payer),
			paidFor: flatAll,
			expenseDate: dateOffset(daysAgo),
			category: key
		});
	await addFlat('Rent', 126000, 'Eli', 14, 'home.rent');
	await addFlat('Electricity', 7430, 'Ada', 10, 'utilities.electricity');
	await addFlat('Internet', 3900, 'Fay', 5, 'utilities.tv-phone-internet');

	const weekend = await createGroup(ada, {
		name: 'Weekend in Tromsø',
		participants: ['Ada', 'Gus'],
		currency: { symbol: 'kr', code: 'NOK' }
	});
	await createExpense(ada, weekend, {
		title: 'Northern lights tour',
		amount: 240000,
		paidBy: weekend.participants.find((p) => p.name === 'Gus')!.id,
		paidFor: weekend.participants.map((p) => p.id),
		expenseDate: dateOffset(20)
	});
	return { ada, trip, dinnerId };
}

async function shot(page: Page, name: string, scheme: string) {
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main')).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({
		path: `${OUT}/${name}-${scheme}.png`,
		animations: 'disabled',
		caret: 'hide'
	});
}

async function takeAll(page: Page, trip: TestGroup, dinnerId: string, scheme: string) {
	await page.goto('/groups');
	await expect(page.getByTestId('global-balance')).toBeVisible();
	await shot(page, 'groups', scheme);

	await page.getByRole('link', { name: trip.name }).click();
	await expect(page.getByText('Concert tickets')).toBeVisible();
	await shot(page, 'expenses', scheme);

	await page.getByRole('link', { name: 'Add expense' }).first().click();
	await expect(page.getByLabel('Title')).toBeFocused();
	await page.getByLabel('Title').fill('Pastéis de nata');
	await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('14.80');
	await page.getByRole('textbox', { name: 'Amount', exact: true }).blur();
	await shot(page, 'add-expense', scheme);

	await page.goto(`/groups/${trip.id}/expenses/${dinnerId}`);
	const history = page.getByTestId('expense-view-history');
	await history.getByRole('button', { name: '2 changes' }).click();
	await expect(history.getByTestId('activity-changes').first()).toBeVisible();
	await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
	await shot(page, 'expense-history', scheme);

	await page.goto(`/groups/${trip.id}/balances`);
	await expect(page.getByRole('heading', { name: /balances/i }).first()).toBeVisible();
	await shot(page, 'balances', scheme);

	// All time, so early January does not shoot a near-empty year.
	await page.goto(`/groups/${trip.id}/stats?range=all`);
	await expect(page.getByText('Groceries').first()).toBeVisible();
	await page.evaluate(() => window.scrollTo(0, 760));
	await shot(page, 'stats', scheme);
}

test('screenshots for the README', async ({ as }) => {
	mkdirSync(OUT, { recursive: true });
	const { ada, trip, dinnerId } = await seed();
	for (const scheme of SCHEMES) {
		const page = await as(ada satisfies TestUser);
		await page.emulateMedia({ colorScheme: scheme });
		await takeAll(page, trip, dinnerId, scheme);
	}
});
