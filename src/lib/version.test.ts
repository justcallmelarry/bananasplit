/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION, releaseNotesUrl } from './version.js';

describe('version', () => {
	it("is package.json's version", () => {
		const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
		expect(APP_VERSION).toBe(pkg.version);
	});

	it('links to the GitHub release of its tag', () => {
		expect(releaseNotesUrl('0.4.2')).toBe(
			'https://github.com/justcallmelarry/bananasplit/releases/tag/v0.4.2'
		);
	});
});
