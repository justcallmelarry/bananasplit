import { describe, expect, it } from 'vitest';
import {
	buildCategoryIndex,
	suggestCategory,
	titleWords,
	type HistoryExpense
} from './category-suggestion.js';

const past = (title: string, category: string, is_reimbursement = false): HistoryExpense => ({
	title,
	category,
	is_reimbursement
});

const suggest = (history: HistoryExpense[], title: string) =>
	suggestCategory(buildCategoryIndex(history), title)?.categoryId ?? null;

describe('titleWords', () => {
	it('lower-cases, drops accents and punctuation, and ignores bare numbers and single letters', () => {
		expect([...titleWords('Café  “Östra”, #1234 — a 2nd visit!')]).toEqual([
			'cafe',
			'ostra',
			'2nd',
			'visit'
		]);
	});

	it('keeps letters of other scripts', () => {
		expect([...titleWords('Привет, мир 日本語')]).toEqual(['привет', 'мир', '日本語']);
	});
});

describe('titleWords in scripts without spaces', () => {
	it('cuts Chinese, Japanese and Thai titles into words', () => {
		expect([...titleWords('全家便利商店台北店')]).toEqual(['全家', '便利', '商店', '台北']);
		expect([...titleWords('セブンイレブンで買い物')]).toEqual(['セブン', 'イレブン', '買い物']);
		expect([...titleWords('ตลาดนัดจตุจักรอาหารเย็น')]).toEqual(['ตลาด', 'นัด', 'จตุจักร', 'อาหาร', 'เย็น']);
	});

	it('keeps Latin words next to them and the voiced marks of kana', () => {
		expect([...titleWords('Lidl ガソリン')]).toEqual(['lidl', 'ガソリン']);
	});
});

describe('suggestCategory', () => {
	it('recognises a Chinese, Japanese or Thai store inside a longer title', () => {
		const history = [
			past('全家便利商店', 'groceries'),
			past('超市午餐', 'eating out'),
			past('ตลาดนัดจตุจักร', 'shopping'),
			past('東京ランチ', 'eating out')
		];
		expect(suggest(history, '全家便利商店台北店')).toBe('groceries');
		expect(suggest(history, '台北 ランチ')).toBe('eating out');
		expect(suggest(history, 'ตลาดนัดจตุจักรอาหารเย็น')).toBe('shopping');
		expect(suggest(history, '加油站')).toBeNull();
	});

	it('suggests the category of an earlier expense with the same title, ignoring case and accents', () => {
		const history = [past('Lidl', 'groceries'), past('Taxi', 'transport')];
		expect(suggest(history, 'LIDL')).toBe('groceries');
		expect(suggest(history, 'táxi')).toBe('transport');
	});

	it('recognises a store at a new place or with a receipt number', () => {
		const history = [
			past('Lidl Kamppi', 'groceries'),
			past('Neste Espoo', 'fuel'),
			past('Cinema', 'fun')
		];
		expect(suggest(history, 'Lidl Sörnäinen')).toBe('groceries');
		expect(suggest(history, 'lidl 20241003')).toBe('groceries');
		expect(suggest(history, 'Neste')).toBe('fuel');
	});

	it('does not suggest anything for a title it has not seen', () => {
		const history = [past('Lidl', 'groceries'), past('Neste', 'fuel')];
		expect(suggest(history, 'Birthday present')).toBeNull();
		expect(suggest(history, 'Zoo')).toBeNull();
	});

	it('needs more than a word that is everywhere in the group, unless the title is just that', () => {
		const history = Array.from({ length: 12 }, (_, i) => past(`Dinner with ${i}ab`, 'eating out'));
		history.push(past('Lidl', 'groceries'));
		expect(suggest(history, 'Dinner at the Lidl farm')).toBeNull();
		expect(suggest(history, 'Dinner')).toBe('eating out');
		expect(suggest(history, 'Lidl')).toBe('groceries');
	});

	it('lets the majority win and stays silent when the history disagrees', () => {
		const mostlyGroceries = [
			...Array.from({ length: 4 }, () => past('K-Market', 'groceries')),
			past('K-Market', 'household')
		];
		expect(suggest(mostlyGroceries, 'K-Market')).toBe('groceries');

		const split = [past('K-Market', 'groceries'), past('K-Market', 'household')];
		expect(suggest(split, 'K-Market')).toBeNull();
		const closeCall = [
			past('K-Market', 'groceries'),
			past('K-Market', 'groceries'),
			past('K-Market', 'household'),
			past('K-Market', 'household')
		];
		expect(suggest(closeCall, 'K-Market')).toBeNull();
	});

	describe('a changed habit', () => {
		const dated = (title: string, category: string, day: number): HistoryExpense => ({
			...past(title, category),
			expense_date: `2026-01-${String(day).padStart(2, '0')}`
		});
		const oldHabit = Array.from({ length: 10 }, (_, i) =>
			dated('Pizza Palace', 'eating out', i + 1)
		);

		it('follows the group to the category it uses now', () => {
			const newHabit = Array.from({ length: 5 }, (_, i) =>
				dated('Pizza Palace', 'groceries', i + 11)
			);
			expect(suggest([...oldHabit, ...newHabit], 'Pizza Palace')).toBe('groceries');
		});

		it('does not depend on the order the history arrives in', () => {
			const newHabit = Array.from({ length: 5 }, (_, i) =>
				dated('Pizza Palace', 'groceries', i + 11)
			);
			expect(suggest([...newHabit, ...oldHabit], 'Pizza Palace')).toBe('groceries');
			expect(suggest([...oldHabit, ...newHabit].reverse(), 'Pizza Palace')).toBe('groceries');
		});

		it('breaks a same-day tie by when the expense was added', () => {
			const history = [
				{ ...dated('Pizza Palace', 'eating out', 5), created: '2026-01-05 10:00:00.000Z' },
				{ ...dated('Pizza Palace', 'eating out', 5), created: '2026-01-05 11:00:00.000Z' },
				{ ...dated('Pizza Palace', 'groceries', 5), created: '2026-01-05 18:00:00.000Z' },
				{ ...dated('Pizza Palace', 'groceries', 5), created: '2026-01-05 19:00:00.000Z' },
				{ ...dated('Pizza Palace', 'groceries', 5), created: '2026-01-05 20:00:00.000Z' }
			];
			expect(suggest(history, 'Pizza Palace')).toBe('groceries');
		});

		it('keeps a long habit through one odd expense', () => {
			expect(suggest([...oldHabit, dated('Pizza Palace', 'groceries', 20)], 'Pizza Palace')).toBe(
				'eating out'
			);
		});
	});

	it('ignores reimbursements and expenses without a category', () => {
		const history = [
			past('Lidl', '', false),
			past('Lidl', 'groceries', true),
			past('Neste', 'fuel')
		];
		expect(suggest(history, 'Lidl')).toBeNull();
	});

	it('reports how many earlier expenses back the suggestion', () => {
		const index = buildCategoryIndex([
			past('Lidl', 'groceries'),
			past('Lidl Kamppi', 'groceries'),
			past('Neste', 'fuel')
		]);
		expect(suggestCategory(index, 'Lidl')).toEqual({ categoryId: 'groceries', votes: 2 });
	});

	it('suggests nothing for a very short or empty title or an empty history', () => {
		const index = buildCategoryIndex([past('Lidl', 'groceries')]);
		expect(suggestCategory(index, '')).toBeNull();
		expect(suggestCategory(index, 'li')).toBeNull();
		expect(suggestCategory(buildCategoryIndex([]), 'Lidl')).toBeNull();
	});

	it('is not led on by a short filler word two titles share', () => {
		const history = [past('Pizza for kids', 'groceries'), past('Neste', 'fuel')];
		expect(suggest(history, 'Gift for Marko')).toBeNull();
		expect(suggest(history, 'Pizza for the team')).toBe('groceries');
	});

	it('does not match part of a word', () => {
		expect(suggest([past('Lidl', 'groceries')], 'Lidlington')).toBeNull();
	});
});

describe('a group with a single earlier expense', () => {
	it('already suggests its category for the same store elsewhere', () => {
		expect(suggest([past('Lidl Kamppi', 'groceries')], 'Lidl Pasila')).toBe('groceries');
	});
});
