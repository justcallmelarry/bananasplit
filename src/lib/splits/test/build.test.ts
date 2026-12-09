/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { buildSplits, outfile } from '../../../../scripts/build-splits.mjs';

it('hooks/lib/splits.js is built from the current source (npm run build:splits)', async () => {
	expect(readFileSync(outfile, 'utf8')).toBe(await buildSplits());
});
