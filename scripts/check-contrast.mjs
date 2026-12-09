// WCAG contrast gate for the colour tokens (bananasplit#62). Usage:
//   node scripts/check-contrast.mjs [css file] [light selector] [dark selector]
// Defaults: src/app.css, ':root', '.dark'. Exits 1 when a pair is below its minimum.
import { readFileSync } from 'node:fs';

const [file = 'src/app.css', lightSel = ':root', darkSel = '.dark'] = process.argv.slice(2);
const css = readFileSync(file, 'utf8');

/** The custom properties declared directly in the first rule whose selector is exactly `selector`. */
function block(selector) {
	const re = new RegExp(
		`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`
	);
	const match = css.match(re);
	if (!match) throw new Error(`no rule for ${selector} in ${file}`);
	return Object.fromEntries(
		[...match[2].matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()])
	);
}

/** oklch(L C h [/ a]) -> gamma-encoded sRGB [r, g, b] in 0..1 plus alpha. */
function parse(value) {
	const m = value.match(
		/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)(%?))?\s*\)$/
	);
	if (!m) throw new Error(`unsupported colour ${value}`);
	const L = Number(m[1]) / (m[2] ? 100 : 1);
	const C = Number(m[3]);
	const h = (Number(m[4]) * Math.PI) / 180;
	const alpha = m[5] === undefined ? 1 : Number(m[5]) / (m[6] ? 100 : 1);
	const a = C * Math.cos(h);
	const b = C * Math.sin(h);
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
	const linear = [
		4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s
	].map((c) => Math.min(1, Math.max(0, c)));
	const encode = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
	return { rgb: linear.map(encode), alpha };
}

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
console.log(
	failed ? `${failed} pair(s) below WCAG AA in ${file}` : `All token pairs meet WCAG AA in ${file}`
);
process.exit(failed ? 1 : 0);
