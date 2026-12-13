/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import messages from '../i18n/messages/en-US.json' with { type: 'json' };
import { categoryLabel, groupingLabel } from './category-names.js';

const slug = (text: string) =>
	text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');

const seed = readFileSync(
	fileURLToPath(new URL('../../../migrations/1796826001_categories_seed.js', import.meta.url)),
	'utf8'
);
const seeded = [...seed.matchAll(/\[\d+, '([^']+)', '([^']+)'\]/g)].map(([, grouping, name]) => ({
	grouping,
	name,
	key: `${slug(grouping)}.${slug(name)}`
}));

describe('category names', () => {
	it('en-US has a message for every seeded category and group, equal to the stored name', () => {
		expect(seeded).toHaveLength(44);
		for (const { grouping, name, key } of seeded) {
			expect(categoryLabel(key, 'stored'), key).toBe(name);
			expect(groupingLabel(grouping), grouping).toBe(grouping);
		}
	});

	it('has no messages for categories that are not seeded', () => {
		const keys = Object.entries(messages.Categories.names).flatMap(([group, names]) =>
			Object.keys(names).map((name) => `${group}.${name}`)
		);
		expect(keys.sort()).toEqual(seeded.map((c) => c.key).sort());
		expect(Object.keys(messages.Categories.groups).sort()).toEqual(
			[...new Set(seeded.map((c) => slug(c.grouping)))].sort()
		);
	});

	it('keeps the stored name for a category or group the catalogue does not know', () => {
		expect(categoryLabel('custom.thing', 'Thing')).toBe('Thing');
		expect(groupingLabel('Custom')).toBe('Custom');
	});
});
