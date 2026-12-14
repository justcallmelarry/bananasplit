// Generates the logo, favicon, PWA/Apple icons and the OG image into static/ from the mark geometry
// (src/lib/brand/mark.ts), the wordmark outlines (wordmark.json, from wordmark.py) and the colour
// tokens in src/app.css. Rasterizes with Playwright's Chromium.
//
//   npm i --no-save playwright && node scripts/brand/assets.mjs
//   (on NixOS also set CHROMIUM=/path/to/chromium; PLAYWRIGHT=<module path> to use another install)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { MARK } from '../../src/lib/brand/mark.ts';
import { oklchToHex, tokenBlock } from '../lib/oklch.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const css = await readFile(`${root}src/app.css`, 'utf8');
const light = tokenBlock(css, ':root');
const dark = tokenBlock(css, '.dark');
const color = {
	lemon: oklchToHex(light.primary),
	tile: oklchToHex(light.secondary),
	tileDark: oklchToHex(dark.secondary),
	ink: oklchToHex(light.foreground),
	inkMuted: oklchToHex(light['muted-foreground']),
	night: oklchToHex(dark.background),
	cream: oklchToHex(dark.foreground),
	creamMuted: oklchToHex(dark['muted-foreground'])
};
const wordmark = JSON.parse(await readFile(`${root}scripts/brand/wordmark.json`, 'utf8'));

/**
 * The mark's elements on the 48x48 grid: the tile (unless `tile` is false), bars, banana, stem and
 * nub. Without `tileColor`, the tile colour comes from the `t` and `tf` CSS classes.
 */
function markBody(tileColor, { tile = true } = {}) {
	const stroke = tileColor ? `stroke="${tileColor}"` : 'class="t"';
	const fill = tileColor ? `fill="${tileColor}"` : 'class="tf"';
	const { stroke: w } = MARK;
	return (
		(tile ? `<rect width="48" height="48" rx="${MARK.tileRadius}" ${fill}/>` : '') +
		`<path d="${MARK.bars}" fill="none" stroke="${color.lemon}" stroke-width="${w.bars}" stroke-linecap="round"/>` +
		`<path d="${MARK.banana}" fill="${color.lemon}" ${stroke} stroke-width="${w.knockout}" stroke-linejoin="round" paint-order="stroke"/>` +
		`<path d="${MARK.stem}" fill="none" stroke="${color.lemon}" stroke-width="${w.stem}" stroke-linecap="round"/>` +
		`<circle cx="${MARK.nub[0]}" cy="${MARK.nub[1]}" r="${MARK.nubRadius}" ${fill}/>`
	);
}

const svg = (viewBox, body, extra = '') =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"${extra}>${body}</svg>\n`;

/** The mark without its own tile on a full-bleed square of the tile colour, scaled to `scale`. */
function bleedSvg(scale) {
	const inset = (48 / scale - 48) / 2;
	const side = 48 + 2 * inset;
	return svg(
		`${-inset} ${-inset} ${side} ${side}`,
		`<rect x="${-inset}" y="${-inset}" width="${side}" height="${side}" fill="${color.tile}"/>` +
			markBody(color.tile, { tile: false })
	);
}

/** Mark + wordmark, laid out like `<Logo>`; `banana` and `split` take their own colours. */
function logoSvg(ink, muted, tile) {
	const b = wordmark.bounds;
	const scale = 30 / (b.height + 0); // cap height of the wordmark ~ 0.6 x the 48-unit mark
	const textX = 56;
	const textY = 24 - (b.height * scale) / 2 - b.y * scale + 1;
	const width = textX + (b.x + b.width) * scale + 2;
	const text = `<g transform="translate(${textX - b.x * scale} ${textY}) scale(${scale})"><path d="${wordmark.parts.banana.d}" fill="${ink}"/><path d="${wordmark.parts.split.d}" fill="${muted}"/></g>`;
	return svg(`0 0 ${width.toFixed(1)} 48`, markBody(tile) + text);
}

const adaptiveFavicon = svg(
	'0 0 48 48',
	`<style>.t{stroke:${color.tile}}.tf{fill:${color.tile}}@media (prefers-color-scheme:dark){.t{stroke:${color.tileDark}}.tf{fill:${color.tileDark}}}</style>` +
		markBody(null)
);

const files = {
	'static/favicon.svg': adaptiveFavicon,
	'static/brand/mark.svg': svg('0 0 48 48', markBody(color.tile)),
	'static/brand/mark-dark.svg': svg('0 0 48 48', markBody(color.tileDark)),
	'static/brand/logo.svg': logoSvg(color.ink, color.inkMuted, color.tile),
	'static/brand/logo-dark.svg': logoSvg(color.cream, color.creamMuted, color.tileDark)
};
await mkdir(`${root}static/brand`, { recursive: true });
for (const [path, content] of Object.entries(files)) await writeFile(`${root}${path}`, content);

const playwright = await import(process.env.PLAYWRIGHT ?? 'playwright');
const { chromium } = playwright.default ?? playwright;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });

async function render(html, width, height, transparent = false) {
	const page = await browser.newPage({ viewport: { width, height } });
	await page.setContent(
		`<!doctype html><html><head><style>html,body{margin:0;background:transparent}svg{display:block;width:${width}px;height:${height}px}</style></head><body>${html}</body></html>`
	);
	await page.evaluate(() => document.fonts.ready);
	const png = await page.screenshot({ omitBackground: transparent, type: 'png' });
	await page.close();
	return png;
}

// The mark is its own rounded tile; apple-touch and maskable icons are full bleed (the platform
// rounds or masks them), the maskable one with the banana inside the 80% safe circle.
const appIcon = svg('0 0 48 48', markBody(color.tile));
const fullBleed = bleedSvg(0.86);
const maskable = bleedSvg(0.68);
const faviconPng = appIcon;

await writeFile(`${root}static/icon-192.png`, await render(appIcon, 192, 192, true));
await writeFile(`${root}static/icon-512.png`, await render(appIcon, 512, 512, true));
await writeFile(`${root}static/icon-maskable-512.png`, await render(maskable, 512, 512));
// iOS rounds the corners itself and shows black behind transparency.
await writeFile(`${root}static/apple-touch-icon.png`, await render(fullBleed, 180, 180));

// favicon.ico: PNG-compressed entries (supported by every current browser).
const sizes = [16, 32, 48];
const pngs = [];
for (const size of sizes) pngs.push(await render(faviconPng, size, size, true));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((size, i) => {
	const entry = 6 + 16 * i;
	header.writeUInt8(size, entry);
	header.writeUInt8(size, entry + 1);
	header.writeUInt16LE(1, entry + 4);
	header.writeUInt16LE(32, entry + 6);
	header.writeUInt32LE(pngs[i].length, entry + 8);
	header.writeUInt32LE(offset, entry + 12);
	offset += pngs[i].length;
});
await writeFile(`${root}static/favicon.ico`, Buffer.concat([header, ...pngs]));

// Open Graph image: wordmark, tagline and a large mark on the dark background.
const font = await readFile(
	`${root}node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2`
);
const og = `<style>@font-face{font-family:Outfit;src:url(data:font/woff2;base64,${font.toString('base64')})}
.og{width:1200px;height:630px;box-sizing:border-box;padding:80px 90px;background:${color.night};color:${color.cream};font-family:Outfit;display:flex;align-items:center;gap:70px}
.og svg{width:auto;height:auto}.big{width:330px!important;height:330px!important;flex:none}
.logo{width:520px!important;height:auto!important}
h1{font-size:60px;line-height:1.08;font-weight:600;margin:40px 0 18px;letter-spacing:-0.02em}
p{font-size:28px;margin:0;color:${color.creamMuted}}</style>
<div class="og"><div class="big">${files['static/brand/mark-dark.svg']}</div><div>
<div class="logo">${files['static/brand/logo-dark.svg']}</div>
<h1>Split the bill,<br>not the friendship.</h1><p>Shared expenses for trips, flats and friends.</p></div></div>`;
await writeFile(`${root}static/og-image.png`, await render(og, 1200, 630));

await browser.close();
console.log('wrote', [...Object.keys(files), 'static/*.png', 'static/favicon.ico'].join(', '));
