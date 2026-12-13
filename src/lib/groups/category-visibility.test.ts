import { describe, expect, it } from 'vitest';
import { buildCategoryIndex, suggestCategory } from './category-suggestion.js';
import { frequentCategories } from './frequent-categories.js';
import { visibleCategories, visibleHistory } from './category-visibility.js';

const category = (id: string, key = `x.${id}`) => ({ id, key });
const all = [category('a'), category('b'), category('c'), category('g', 'uncategorized.general')];

describe('visibleCategories', () => {
	it('offers everything when nothing is hidden', () => {
		expect(visibleCategories(all, []).map((c) => c.id)).toEqual(['a', 'b', 'c', 'g']);
	});

	it('leaves the hidden ones out', () => {
		expect(visibleCategories(all, ['a', 'c']).map((c) => c.id)).toEqual(['b', 'g']);
	});

	it('keeps a hidden category that an expense already has', () => {
		expect(visibleCategories(all, ['a', 'c'], ['c']).map((c) => c.id)).toEqual(['b', 'c', 'g']);
	});

	it('never hides the default category, whatever the list says', () => {
		expect(visibleCategories(all, ['g', 'a']).map((c) => c.id)).toEqual(['b', 'c', 'g']);
	});

	it('ignores hidden ids that are not categories any more', () => {
		expect(visibleCategories(all, ['gone']).map((c) => c.id)).toEqual(['a', 'b', 'c', 'g']);
	});
});

describe('visibleHistory', () => {
	const history = [
		{ title: 'Lidl Kamppi', category: 'a', is_reimbursement: false },
		{ title: 'Lidl Pasila', category: 'a', is_reimbursement: false },
		{ title: 'Lidl Itis', category: 'a', is_reimbursement: false },
		{ title: 'Taxi home', category: 'b', is_reimbursement: false },
		{ title: 'Taxi back', category: 'b', is_reimbursement: false },
		{ title: 'Taxi again', category: 'b', is_reimbursement: false }
	];

	it('drops expenses of hidden categories, and keeps the one in use', () => {
		expect(visibleHistory(history, ['a']).map((e) => e.category)).toEqual(['b', 'b', 'b']);
		expect(visibleHistory(history, ['a'], ['a'])).toHaveLength(6);
		expect(visibleHistory(history, [])).toHaveLength(6);
	});

	it('means a hidden category is never suggested', () => {
		const shown = buildCategoryIndex(history);
		expect(suggestCategory(shown, 'Lidl Sörnäinen')?.categoryId).toBe('a');
		const filtered = buildCategoryIndex(visibleHistory(history, ['a']));
		expect(suggestCategory(filtered, 'Lidl Sörnäinen')).toBeNull();
	});

	it('means a hidden category is not among the frequent ones', () => {
		expect(frequentCategories(history)).toContain('a');
		expect(frequentCategories(visibleHistory(history, ['a']))).toEqual(['b']);
	});
});
