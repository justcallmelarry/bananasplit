import type { Page } from '@playwright/test';
import {
	createExpense,
	createGroup,
	createUser,
	joinGroup,
	participantsOf,
	type TestUser
} from './api.js';
import { expect, test } from './fixtures.js';
import { addExpense, expenseLink, openGroup } from './offline/actions.js';

const REALTIME = '/api/realtime';

/** What a page tells the server it wants to hear about, and how many streams it holds open. */
function watchStream(page: Page) {
	const submitted: string[][] = [];
	let open = 0;
	const isStream = (url: string, method: string, expected: string) =>
		new URL(url).pathname === REALTIME && method === expected;
	page.on('request', (request) => {
		if (isStream(request.url(), request.method(), 'GET')) open++;
	});
	const closed = (request: { url(): string; method(): string }) => {
		if (isStream(request.url(), request.method(), 'GET')) open--;
	};
	page.on('requestfailed', closed);
	page.on('requestfinished', closed);
	page.on('response', async (response) => {
		const request = response.request();
		if (!isStream(request.url(), request.method(), 'POST') || !response.ok()) return;
		submitted.push((JSON.parse(request.postData() ?? '{}').subscriptions as string[]) ?? []);
	});
	return {
		/** The topics of the last subscription the server accepted, without the connect marker. */
		get topics() {
			return (submitted.at(-1) ?? []).filter((topic) => topic !== 'PB_CONNECT');
		},
		get submissions() {
			return submitted.length;
		},
		get open() {
			return open;
		}
	};
}

async function setup() {
	const owner = await createUser();
	const member = await createUser();
	const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
	await joinGroup(member, group, 'Cy');
	const ada = group.participants.find((p) => p.name === 'Ada')!;
	const cy = (await participantsOf(member, group.id)).find((p) => p.name === 'Cy')!;
	return { owner, member, group, ada, cy };
}

const lunchBy = (
	user: TestUser,
	group: Awaited<ReturnType<typeof setup>>['group'],
	by: string,
	ada: string
) => createExpense(user, group, { title: 'Lunch', amount: 2400, paidBy: by, paidFor: [by, ada] });

test.describe('a group open on screen follows what others do in it', () => {
	test('an expense added by another member appears without a reload, with a notice and new balances', async ({
		as
	}) => {
		const { owner, member, group } = await setup();
		const watching = await as(owner);
		const stream = watchStream(watching);
		await openGroup(watching, group);
		await expect.poll(() => stream.submissions).toBeGreaterThan(0);

		const acting = await as(member);
		await openGroup(acting, group);
		await addExpense(acting, group, { title: 'Lunch', amount: '24' });

		await expect(expenseLink(watching, 'Lunch')).toBeVisible();
		await expect(watching.getByText('Cy created the expense Lunch')).toBeVisible();

		await watching.getByRole('link', { name: 'Balances' }).click();
		await expect(watching.getByText('No balances yet')).toHaveCount(0);
		await expect(watching.getByText('Cy', { exact: true }).first()).toBeVisible();

		await expenseLink(acting, 'Lunch').click();
		await acting.getByRole('button', { name: 'Delete' }).click();
		await acting.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
		await watching.getByRole('link', { name: 'Expenses' }).click();
		await expect(expenseLink(watching, 'Lunch')).toHaveCount(0);
	});

	test('your own changes make no notice', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openGroup(page, group);
		await addExpense(page, group, { title: 'Coffee', amount: '4' });
		await expect(page.getByText('created the expense Coffee')).toHaveCount(0);
	});

	test('the notice can be turned off on the account page, and the list still follows', async ({
		as
	}) => {
		const { owner, member, group, cy, ada } = await setup();
		const watching = await as(owner);
		const stream = watchStream(watching);
		await watching.goto('/account');
		const toggle = watching.getByRole('switch', {
			name: 'Tell me when someone else changes the group'
		});
		await expect(toggle).toBeChecked();
		await toggle.click();
		await expect(toggle).not.toBeChecked();

		await openGroup(watching, group);
		await expect.poll(() => stream.submissions).toBeGreaterThan(0);
		await lunchBy(member, group, cy.id, ada.id);
		await expect(expenseLink(watching, 'Lunch')).toBeVisible();
		await expect(watching.getByText('created the expense Lunch')).toHaveCount(0);
	});

	test('follows only the group on screen and lets go of the stream when it is left', async ({
		as
	}) => {
		const owner = await createUser();
		const first = await createGroup(owner, { participants: ['Ada', 'Bo'] });
		const second = await createGroup(owner, { participants: ['Ada', 'Bo'] });
		const page = await as(owner);
		const stream = watchStream(page);

		await openGroup(page, first);
		await expect.poll(() => stream.topics.length).toBeGreaterThan(0);
		expect(stream.topics.every((topic) => topic.includes(first.id))).toBe(true);
		expect(stream.open).toBe(1);

		await page.goto('/groups');
		await page.getByRole('link', { name: second.name }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${second.id}/expenses`);
		await expect
			.poll(() => stream.topics.length > 0 && stream.topics.every((t) => t.includes(second.id)))
			.toBe(true);

		await page.goto('/account');
		await expect.poll(() => stream.open).toBe(0);
	});

	test('pulls every minute instead when the stream is blocked', async ({ as }) => {
		const { owner, member, group, cy, ada } = await setup();
		const page = await as(owner);
		await page.route(`**${REALTIME}`, (route) => route.abort());
		await page.clock.install();
		await openGroup(page, group);
		await expect(page.getByRole('link', { name: 'Add expense' }).first()).toBeVisible();

		await lunchBy(member, group, cy.id, ada.id);
		await page.clock.runFor(61_000);
		await expect(expenseLink(page, 'Lunch')).toBeVisible();
	});
});
