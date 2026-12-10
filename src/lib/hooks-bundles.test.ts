/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { buildBundle, bundles, outfile } from '../../scripts/build-hooks.mjs';

it.each(Object.keys(bundles) as (keyof typeof bundles)[])(
	'hooks/lib/%s.js is built from the current source (npm run build:hooks)',
	async (name) => {
		expect(readFileSync(outfile(name), 'utf8')).toBe(await buildBundle(name));
	}
);
