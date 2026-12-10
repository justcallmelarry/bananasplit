/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { categoryIcon, CATEGORY_ICON_KEYS } from './category-icons.js';

const slug = (text: string) =>
	text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');

const seed = readFileSync(
	fileURLToPath(new URL('../../../migrations/1796826001_categories_seed.js', import.meta.url)),
	'utf8'
);
const seededKeys = [...seed.matchAll(/\[\d+, '([^']+)', '([^']+)'\]/g)].map(
	([, grouping, name]) => `${slug(grouping)}.${slug(name)}`
);

describe('categoryIcon', () => {
	it('has an icon for every seeded category and for nothing else', () => {
		expect(seededKeys).toHaveLength(44);
		expect([...CATEGORY_ICON_KEYS].sort()).toEqual([...seededKeys].sort());
	});

	it('falls back to the generic icon for unknown or missing categories', () => {
		expect(categoryIcon(undefined)).toBe(categoryIcon('uncategorized.general'));
		expect(categoryIcon('nope.nothing')).toBe(categoryIcon('uncategorized.general'));
	});

	it('gives different categories their own icons', () => {
		expect(categoryIcon('food-and-drink.groceries')).not.toBe(categoryIcon('transportation.plane'));
	});
});
