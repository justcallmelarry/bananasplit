import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
	createExpense,
	createGroup,
	createUser,
	dateOffset,
	deleteExpense,
	type TestGroup
} from './api.js';
import { expect, test } from './fixtures.js';

const VIEWPORTS = [
	{ name: '360px', width: 360, height: 740 },
	{ name: '768px', width: 768, height: 1024 }
];
const SCHEMES = ['light', 'dark'] as const;

async function settle(page: Page) {
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main, [role="main"]').first()).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
}

/** Fails with any axe violation (WCAG A to 2.2 AA and best practices), and with a page that scrolls sideways. */
async function audit(page: Page, label: string) {
	await settle(page);
	const results = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
		.analyze();
	const violations = results.violations.map((v) => ({
		rule: v.id,
		impact: v.impact,
		help: v.help,
		targets: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')}: ${n.html.slice(0, 140)}`)
	}));
	expect.soft(violations, `${label}: accessibility violations`).toEqual([]);

	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - document.documentElement.clientWidth
	);
	expect.soft(overflow, `${label}: horizontal overflow in px`).toBeLessThanOrEqual(0);
}

async function seedGroup() {
	const owner = await createUser({ name: 'Olive' });
	const group = await createGroup(owner, { participants: ['Olive', 'Ada', 'Bo'] });
	const [olive, ada, bo] = ['Olive', 'Ada', 'Bo'].map(
		(name) => group.participants.find((p) => p.name === name)!.id
	);
	const dinner = await createExpense(owner, group, {
		title: 'Dinner',
		amount: 8450,
		paidBy: olive,
		paidFor: [olive, ada, bo],
		category: 'food-and-drink.dining-out',
		expenseDate: dateOffset(3)
	});
	await createExpense(owner, group, {
		title: 'Hotel in Zürich',
		amount: 21000,
		paidBy: ada,
		paidFor: [olive, ada],
		expenseDate: dateOffset(2),
		original: { amount: 20000, currency: 'CHF', rate: 1.05 }
	});
	await createExpense(owner, group, {
		title: 'Rent',
		amount: 90000,
		paidBy: bo,
		paidFor: [olive, ada, bo],
		expenseDate: dateOffset(0),
		recurrence: { rule: 'MONTHLY' }
	});
	return { owner, group, dinnerId: dinner.id };
}

const inGroup = (group: TestGroup, path: string) => `/groups/${group.id}${path}`;

for (const scheme of SCHEMES) {
	for (const viewport of VIEWPORTS) {
		test.describe(`accessibility, ${scheme}, ${viewport.name}`, () => {
			test('public pages', async ({ browser }) => {
				const context = await browser.newContext({
					colorScheme: scheme,
					viewport: { width: viewport.width, height: viewport.height }
				});
				const page = await context.newPage();
				for (const path of ['/landing', '/sign-in', '/register', '/forgot-password', '/404']) {
					await page.goto(path);
					await audit(page, path);
				}
				await page.goto('/sign-in');
				await page.getByRole('button', { name: 'Sign in', exact: true }).click();
				await expect(page.getByRole('alert').first()).toBeVisible();
				await audit(page, 'sign-in with errors');
				await context.close();
			});

			test('the invitation page of a stranger', async ({ as }) => {
				const { group } = await seedGroup();
				const stranger = await createUser({ name: 'Sam' });
				const page = await as(stranger);
				await page.setViewportSize({ width: viewport.width, height: viewport.height });
				await page.emulateMedia({ colorScheme: scheme });
				await page.goto(`/invite/${group.inviteKey}`);
				await expect(page.getByRole('radio', { name: 'Ada' })).toBeVisible();
				await audit(page, 'invitation');
			});

			test('signed-in pages of an account and its group', async ({ as }) => {
				const { owner, group, dinnerId } = await seedGroup();
				const page = await as(owner);
				await page.setViewportSize({ width: viewport.width, height: viewport.height });
				await page.emulateMedia({ colorScheme: scheme });

				const paths = [
					'/groups',
					'/groups/new',
					'/groups/import',
					'/account',
					inGroup(group, '/expenses'),
					inGroup(group, '/expenses/create'),
					inGroup(group, `/expenses/${dinnerId}`),
					inGroup(group, `/expenses/${dinnerId}/edit`),
					inGroup(group, '/balances'),
					inGroup(group, '/stats'),
					inGroup(group, '/activity'),
					inGroup(group, '/information'),
					inGroup(group, '/settings')
				];
				for (const path of paths) {
					await page.goto(path);
					await audit(page, path);
				}
			});

			test('the expense form with Advanced open and a validation error', async ({ as }) => {
				const { owner, group } = await seedGroup();
				const page = await as(owner);
				await page.setViewportSize({ width: viewport.width, height: viewport.height });
				await page.emulateMedia({ colorScheme: scheme });
				await page.goto(inGroup(group, '/expenses/create'));
				await settle(page);
				await page.getByTestId('advanced-trigger').click();
				await page.getByRole('button', { name: 'Add expense' }).click();
				await expect(page.getByRole('alert').first()).toBeVisible();
				await audit(page, 'expense form with errors');
			});

			test('a deleted expense, in the list and on its page', async ({ as }) => {
				const { owner, group, dinnerId } = await seedGroup();
				await deleteExpense(owner, group, dinnerId);
				const page = await as(owner);
				await page.setViewportSize({ width: viewport.width, height: viewport.height });
				await page.emulateMedia({ colorScheme: scheme });
				await page.goto(inGroup(group, '/expenses'));
				await page.getByRole('tab', { name: /^Deleted/ }).click();
				await expect(page.getByTestId('deleted-expense')).toBeVisible();
				await audit(page, 'deleted expenses');
				await page.goto(inGroup(group, `/expenses/${dinnerId}`));
				await expect(page.getByTestId('deleted-note')).toBeVisible();
				await audit(page, 'deleted expense page');
			});

			test('a confirmation dialog', async ({ as }) => {
				const { owner, group, dinnerId } = await seedGroup();
				const page = await as(owner);
				await page.setViewportSize({ width: viewport.width, height: viewport.height });
				await page.emulateMedia({ colorScheme: scheme });
				await page.goto(inGroup(group, `/expenses/${dinnerId}/edit`));
				await settle(page);
				// At the top, whichever small control sits at the fold is under the fixed save bar.
				await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
				await page.getByRole('button', { name: 'Delete' }).first().click();
				await expect(page.getByRole('alertdialog')).toBeVisible();
				await audit(page, 'delete dialog');
			});
		});
	}
}

test.describe('accessibility, right to left', () => {
	for (const locale of ['ar', 'fa', 'he']) {
		test(`${locale} pages are mirrored and have no violations`, async ({ as }) => {
			const { owner, group } = await seedGroup();
			const page = await as(owner, { locale });
			await page.setViewportSize({ width: 360, height: 740 });
			for (const path of ['/groups', inGroup(group, '/expenses'), inGroup(group, '/balances')]) {
				await page.goto(path);
				await settle(page);
				await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
				await audit(page, `${locale} ${path}`);
			}
		});
	}
});

test.describe('keyboard', () => {
	test('a confirmation dialog traps focus, closes on Escape and hands focus back', async ({
		as
	}) => {
		const { owner, group, dinnerId } = await seedGroup();
		const page = await as(owner);
		await page.goto(inGroup(group, `/expenses/${dinnerId}/edit`));
		await settle(page);

		const trigger = page.getByRole('button', { name: 'Delete' }).first();
		await trigger.focus();
		await page.keyboard.press('Enter');
		const dialog = page.getByRole('alertdialog');
		await expect(dialog).toBeVisible();

		for (let i = 0; i < 6; i++) {
			await page.keyboard.press('Tab');
			expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
		}
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(trigger).toBeFocused();
	});

	test('every control on the expense form shows where focus is', async ({ as }) => {
		const { owner, group } = await seedGroup();
		const page = await as(owner);
		await page.goto(inGroup(group, '/expenses/create'));
		await settle(page);
		await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });

		const unmarked: string[] = [];
		let previous = '';
		for (let i = 0; i < 30; i++) {
			await page.keyboard.press('Tab');
			const stop = await page.evaluate(() => {
				const el = document.activeElement;
				if (!el || el === document.body) return null;
				const shown = (node: Element) => {
					const style = getComputedStyle(node);
					const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
					return outline || /0px 0px 0px [1-9]/.test(style.boxShadow);
				};
				// A field inside an input group shows the ring on the group around it.
				const visible = [el, el.parentElement, el.parentElement?.parentElement].some(
					(node) => node && shown(node)
				);
				return { key: el.outerHTML.slice(0, 160), visible };
			});
			// A date field keeps one element focused while Tab moves between its parts.
			if (!stop || stop.key === previous) continue;
			previous = stop.key;
			if (!stop.visible) unmarked.push(stop.key);
		}
		expect(unmarked).toEqual([]);
	});
});
