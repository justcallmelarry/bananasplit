/// <reference types="node" />
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { oklchToHex, tokenBlock } from '../../../scripts/lib/oklch.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (path: string) => readFileSync(`${root}${path}`, 'utf8');

const manifest = JSON.parse(read('static/manifest.webmanifest'));
const html = read('src/app.html');
const css = read('src/app.css');
const light = oklchToHex(tokenBlock(css, ':root').background);
const dark = oklchToHex(tokenBlock(css, '.dark').background);

describe('web app manifest', () => {
	it('is installable: name, scope, start URL and standalone display', () => {
		expect(manifest).toMatchObject({
			id: '/',
			name: 'bananasplit',
			start_url: '/',
			scope: '/',
			display: 'standalone'
		});
	});

	it('has the 192 and 512 icons and a maskable one, all present in static/', () => {
		const sizes = (purpose: string) =>
			manifest.icons.filter((icon: { purpose: string }) => icon.purpose === purpose);
		expect(sizes('any').map((icon: { sizes: string }) => icon.sizes)).toEqual([
			'192x192',
			'512x512'
		]);
		expect(sizes('maskable').map((icon: { sizes: string }) => icon.sizes)).toEqual(['512x512']);
		for (const { src } of manifest.icons)
			expect(statSync(`${root}static${src}`).size).toBeGreaterThan(0);
	});

	it('points shortcuts inside the scope', () => {
		for (const { url } of manifest.shortcuts) expect(url.startsWith(manifest.scope)).toBe(true);
	});

	it('offers "Add expense" and "Your groups" as shortcuts', () => {
		expect(manifest.shortcuts.map((s: { url: string }) => s.url)).toEqual([
			'/add-expense',
			'/groups'
		]);
	});

	it('uses the light background token for the theme and background colours', () => {
		expect(manifest.theme_color).toBe(light);
		expect(manifest.background_color).toBe(light);
	});

	it('is linked from app.html with theme colours matching the tokens', () => {
		expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
		expect(html).toContain(`content="${light}" media="(prefers-color-scheme: light)"`);
		expect(html).toContain(`content="${dark}" media="(prefers-color-scheme: dark)"`);
	});

	it('gives offline.html the same background, ink and lemon as the tokens', () => {
		const offline = read('static/offline.html');
		const lightTokens = tokenBlock(css, ':root');
		const darkTokens = tokenBlock(css, '.dark');
		for (const hex of [
			light,
			dark,
			oklchToHex(lightTokens.foreground),
			oklchToHex(darkTokens.foreground),
			oklchToHex(lightTokens.primary),
			oklchToHex(lightTokens['muted-foreground'])
		]) {
			expect(offline).toContain(hex);
		}
	});

	it('precaches an offline page that exists', () => {
		expect(statSync(`${root}static/offline.html`).size).toBeGreaterThan(0);
	});
});
