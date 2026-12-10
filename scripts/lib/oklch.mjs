/**
 * oklch(L C h [/ a]) -> gamma-encoded sRGB channels in 0..1 (clipped to the gamut) and alpha.
 * @param {string} value
 */
export function parseOklch(value) {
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
	/** @param {number} c */
	const encode = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
	return { rgb: linear.map(encode), alpha };
}

/** @param {string} value */
export function oklchToHex(value) {
	return (
		'#' +
		parseOklch(value)
			.rgb.map((c) =>
				Math.round(c * 255)
					.toString(16)
					.padStart(2, '0')
			)
			.join('')
	);
}

/**
 * The custom properties declared directly in the first rule whose selector is exactly `selector`.
 * @param {string} css
 * @param {string} selector
 * @returns {Record<string, string>}
 */
export function tokenBlock(css, selector) {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const match = css.match(new RegExp(`(^|\\n)${escaped}\\s*\\{([^}]*)\\}`));
	if (!match) throw new Error(`no rule for ${selector}`);
	return Object.fromEntries(
		[...match[2].matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()])
	);
}
