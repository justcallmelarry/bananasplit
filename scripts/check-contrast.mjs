// WCAG contrast gate for the colour tokens (bananasplit#62). Usage:
//   node scripts/check-contrast.mjs [css file] [light selector] [dark selector]
// Defaults: src/app.css, ':root', '.dark'. Exits 1 when a pair is below its minimum.
import { readFileSync } from 'node:fs';
import { parseOklch, tokenBlock } from './lib/oklch.mjs';

const [file = 'src/app.css', lightSel = ':root', darkSel = '.dark'] = process.argv.slice(2);
const css = readFileSync(file, 'utf8');

const block = (selector) => tokenBlock(css, selector);
const parse = parseOklch;

function over(fg, bg) {
	return fg.rgb.map((c, i) => c * fg.alpha + bg.rgb[i] * (1 - fg.alpha));
}

function luminance(rgb) {
	const lin = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function ratio(tokens, fgName, bgName) {
	const bg = parse(tokens[bgName]);
	const bgRgb = bg.alpha < 1 ? over(bg, parse(tokens.background)) : bg.rgb;
	const fgRgb = over(parse(tokens[fgName]), { rgb: bgRgb });
	const [hi, lo] = [luminance(fgRgb), luminance(bgRgb)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

function tintedRatio(tokens, fgName, tintName, alpha, surfaceName) {
	const surface = parse(tokens[surfaceName]);
	const bgRgb = over({ ...parse(tokens[tintName]), alpha }, surface);
	const fgRgb = over(parse(tokens[fgName]), { rgb: bgRgb });
	const [hi, lo] = [luminance(fgRgb), luminance(bgRgb)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

// Soft buttons: the token as text on a translucent tint of itself, at rest and hovered
// (button.svelte `destructive`: /10 and /15 in light, /20 and /25 in dark).
const TINTED = [
	{ fg: 'destructive', tint: 'destructive', alphas: { light: [0.1, 0.15], dark: [0.2, 0.25] } }
];

const TEXT = 4.5;
const UI = 3;
const surfaces = ['background', 'card', 'popover', 'muted'];
const pairs = [
	['foreground', 'background', TEXT],
	['card-foreground', 'card', TEXT],
	['popover-foreground', 'popover', TEXT],
	['primary-foreground', 'primary', TEXT],
	['secondary-foreground', 'secondary', TEXT],
	['accent-foreground', 'accent', TEXT],
	['destructive-foreground', 'destructive', TEXT],
	...[
		'muted-foreground',
		'positive',
		'negative',
		'warning',
		'success',
		'pending',
		'automatic',
		'destructive',
		'link'
	].flatMap((fg) => surfaces.map((bg) => [fg, bg, TEXT])),
	['ring', 'background', UI],
	['input', 'background', UI],
	['input', 'card', UI],
	...[1, 2, 3, 4, 5].flatMap((i) => ['background', 'card'].map((bg) => [`chart-${i}`, bg, UI]))
];

let failed = 0;
for (const [mode, selector] of [
	['light', lightSel],
	['dark', darkSel]
]) {
	const tokens = block(selector);
	for (const [fg, bg, min] of pairs) {
		if (!(fg in tokens) || !(bg in tokens)) {
			console.log(`FAIL ${mode.padEnd(5)} ${fg} on ${bg}: token missing`);
			failed++;
			continue;
		}
		const r = ratio(tokens, fg, bg);
		if (r < min) failed++;
		if (r < min || process.env.VERBOSE) {
			console.log(
				`${r < min ? 'FAIL' : 'ok  '} ${mode.padEnd(5)} ${`${fg} on ${bg}`.padEnd(40)} ${r.toFixed(2)} (min ${min})`
			);
		}
	}
}
for (const [mode, selector] of [
	['light', lightSel],
	['dark', darkSel]
]) {
	const tokens = block(selector);
	for (const { fg, tint, alphas } of TINTED) {
		for (const alpha of alphas[mode]) {
			for (const surface of surfaces) {
				const r = tintedRatio(tokens, fg, tint, alpha, surface);
				if (r < TEXT) failed++;
				if (r < TEXT || process.env.VERBOSE) {
					console.log(
						`${r < TEXT ? 'FAIL' : 'ok  '} ${mode.padEnd(5)} ${`${fg} on ${tint}/${alpha * 100} over ${surface}`.padEnd(40)} ${r.toFixed(2)} (min ${TEXT})`
					);
				}
			}
		}
	}
}
// Chart colours must stay distinguishable with colour-vision deficiencies: simulate each
// (Machado et al. 2009, full severity, in linear sRGB) and require a minimum OKLab distance.
const CVD = {
	none: null,
	protanopia: [
		[0.152286, 1.052583, -0.204868],
		[0.114503, 0.786281, 0.099216],
		[-0.003882, -0.048116, 1.051998]
	],
	deuteranopia: [
		[0.367322, 0.860646, -0.227968],
		[0.280085, 0.672501, 0.047413],
		[-0.01182, 0.04294, 0.968881]
	],
	tritanopia: [
		[1.255528, -0.076749, -0.178779],
		[-0.078411, 0.930809, 0.147602],
		[0.004733, 0.691367, 0.3039]
	]
};
const MIN_CHART_DISTANCE = 0.08;
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function oklab([r, g, b]) {
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
	];
}
for (const [mode, selector] of [
	['light', lightSel],
	['dark', darkSel]
]) {
	const tokens = block(selector);
	const names = [1, 2, 3, 4, 5].map((i) => `chart-${i}`).filter((n) => n in tokens);
	for (const [kind, matrix] of Object.entries(CVD)) {
		const points = names.map((n) => {
			const lin = parse(tokens[n]).rgb.map(toLinear);
			const sim = matrix
				? matrix.map((row) =>
						Math.min(
							1,
							Math.max(
								0,
								row.reduce((acc, k, i) => acc + k * lin[i], 0)
							)
						)
					)
				: lin;
			return oklab(sim);
		});
		let worst = { d: Infinity, pair: '' };
		for (let i = 0; i < points.length; i++) {
			for (let j = i + 1; j < points.length; j++) {
				const d = Math.hypot(...points[i].map((v, k) => v - points[j][k]));
				if (d < worst.d) worst = { d, pair: `${names[i]}/${names[j]}` };
			}
		}
		const bad = worst.d < MIN_CHART_DISTANCE;
		if (bad) failed++;
		if (bad || process.env.VERBOSE) {
			console.log(
				`${bad ? 'FAIL' : 'ok  '} ${mode.padEnd(5)} charts, ${kind.padEnd(12)} closest ${worst.pair} ΔEok ${worst.d.toFixed(3)} (min ${MIN_CHART_DISTANCE})`
			);
		}
	}
}

console.log(
	failed
		? `${failed} check(s) failed in ${file}`
		: `All token pairs meet WCAG AA and chart colours stay distinct in ${file}`
);
process.exit(failed ? 1 : 0);
