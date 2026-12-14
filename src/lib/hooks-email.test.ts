/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { oklchToHex, tokenBlock } from '../../scripts/lib/oklch.mjs';

type Colors = Record<
	'page' | 'card' | 'ink' | 'muted' | 'border' | 'lemon' | 'lemonInk' | 'link',
	string
>;

/** The hooks are CommonJS for PocketBase's runtime, so the file is run as a function body. */
function load<T>(path: string): T {
	const module = { exports: {} as T };
	new Function('module', 'exports', readFileSync(new URL(path, import.meta.url), 'utf8'))(
		module,
		module.exports
	);
	return module.exports;
}

const email = load<{
	LIGHT: Colors;
	DARK: Colors;
	emailHtml(fragment: string, meta: { appName: string; appUrl: string }): string;
	emailText(fragment: string): string;
	templateFragment(html: string): string | null;
}>('../../hooks/lib/email.js');

const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
const hex = (block: string, token: string) => oklchToHex(tokenBlock(css, block)[token]);

const fragment = [
	'<h1>Join Trip &amp; more</h1>',
	'<p><b>Max</b> invited you.<br/>Come along.</p>',
	'<p><a class="btn" href="https://split.example/invite/abc?email=a%40b.c">Open the invitation</a></p>',
	'<p class="link">Or open this link: <a href="https://split.example/invite/abc">https://split.example/invite/abc</a></p>',
	'<p class="note">If you do not know Max, you can ignore this email.</p>'
].join('\n');

describe('email layout', () => {
	it('uses the colour tokens of app.css', () => {
		const tokens = (block: string, page: string, border: string): Colors => ({
			page: hex(block, page),
			card: hex(block, 'card'),
			ink: hex(block, 'foreground'),
			muted: hex(block, 'muted-foreground'),
			border: hex(block, border),
			lemon: hex(block, 'primary'),
			lemonInk: hex(block, 'primary-foreground'),
			link: hex(block, 'link')
		});
		expect(email.LIGHT).toEqual(tokens(':root', 'muted', 'border'));
		// Dark borders are translucent in the app; mail gets the opaque muted surface instead.
		expect(email.DARK).toEqual(tokens('.dark', 'background', 'muted'));
	});

	it('inlines the styles of every element of the fragment format', () => {
		const html = email.emailHtml(fragment, {
			appName: 'bananasplit',
			appUrl: 'https://split.example/'
		});
		expect(html).toMatch(/^<!doctype html>/);
		for (const tag of ['<h1 class="h1" style=', '<p class="p" style=', '<p class="note" style=']) {
			expect(html).toContain(tag);
		}
		expect(html).toContain(
			`<a class="btn" style="display:inline-block;padding:13px 24px;border-radius:12px;background:${email.LIGHT.lemon}`
		);
		expect(html).toContain('<a class="a" style=');
		expect(html).toContain('src="https://split.example/icon-192.png"');
		expect(html).toContain('prefers-color-scheme: dark');
		// The preview line is the first paragraph.
		expect(html).toContain('opacity:0">Max invited you.\nCome along.</div>');
	});

	it('escapes the app name and leaves out the logo without an app URL', () => {
		const html = email.emailHtml('<p>Hi</p>', { appName: '<Split>', appUrl: '' });
		expect(html).toContain('&lt;Split&gt;');
		expect(html).not.toContain('<Split>');
		expect(html).not.toContain('<img');
	});

	it('derives the plain text: paragraphs, the button as label and link, no repeated link', () => {
		expect(email.emailText(fragment)).toBe(
			[
				'Join Trip & more',
				'',
				'Max invited you.',
				'Come along.',
				'',
				'Open the invitation: https://split.example/invite/abc?email=a%40b.c',
				'',
				'If you do not know Max, you can ignore this email.'
			].join('\n')
		);
	});

	it('takes the template out of the document PocketBase wraps it in, once', () => {
		const wrapped = `<!DOCTYPE html><html><head><style>p{}</style></head>\n<body>\n${fragment}\n</body>\n</html>`;
		expect(email.templateFragment(wrapped)).toBe(fragment);
		const laidOut = email.emailHtml(fragment, { appName: 'bananasplit', appUrl: '' });
		expect(email.templateFragment(laidOut)).toBeNull();
	});
});
