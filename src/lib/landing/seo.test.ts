/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import english from '../i18n/messages/en-US.json';
import { FEATURE_KEYS } from './content.js';

// The hook libs are CommonJS for goja, but the package is `type: module`, so evaluate the file.
const source = readFileSync(
	fileURLToPath(new URL('../../../hooks/lib/seo.js', import.meta.url)),
	'utf8'
);
const cjs = { exports: {} as Record<string, unknown> };
new Function('module', source)(cjs);
const { robotsTxt, sitemapXml } = cjs.exports as {
	robotsTxt: (origin: string) => string;
	sitemapXml: (origin: string) => string;
};

describe('robots.txt', () => {
	const text = robotsTxt('https://split.example');

	it('allows the landing page and keeps crawlers out of the app, the API and invites', () => {
		expect(text).toContain('User-agent: *');
		expect(text).toContain('Allow: /landing');
		for (const path of ['/api/', '/_/', '/groups', '/account', '/invite/']) {
			expect(text).toContain(`Disallow: ${path}\n`);
		}
	});

	it('names the sitemap by its absolute address and ends with a newline', () => {
		expect(text).toContain('Sitemap: https://split.example/sitemap.xml\n');
		expect(text.endsWith('\n')).toBe(true);
	});
});

describe('sitemap.xml', () => {
	it('lists only the landing page, with an absolute address', () => {
		const xml = sitemapXml('https://split.example');
		expect(xml).toContain('<loc>https://split.example/landing</loc>');
		expect(xml.match(/<url>/g)).toHaveLength(1);
		expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
	});

	it('escapes the address', () => {
		expect(sitemapXml('https://a.example/?x=1&y=2')).toContain('x=1&amp;y=2');
	});
});

describe('landing copy', () => {
	it('has a title and description of a length search engines show', () => {
		expect(english.Landing.metaTitle.length).toBeLessThanOrEqual(70);
		expect(english.Landing.metaDescription.length).toBeGreaterThanOrEqual(50);
		expect(english.Landing.metaDescription.length).toBeLessThanOrEqual(160);
	});

	it('lists each feature once', () => {
		expect(new Set(FEATURE_KEYS).size).toBe(FEATURE_KEYS.length);
		for (const key of FEATURE_KEYS) {
			expect(english.Landing.features[key].title).toBeTruthy();
			expect(english.Landing.features[key].body).toBeTruthy();
		}
	});
});
