/// <reference path="../../pocketbase/pb_data/types.d.ts" />

/** The env var, trimmed; blank counts as unset. */
function getEnv(key) {
	const value = String($os.getenv(key) || '').trim();
	return value === '' ? undefined : value;
}

/** Spliit's boolean parsing: true|yes|1|on, case-insensitive. Anything else is false. */
function parseBool(value) {
	return ['true', 'yes', '1', 'on'].includes(
		String(value || '')
			.trim()
			.toLowerCase()
	);
}

/** A comma-separated list without blanks or repeats, in order: "a, b,,a" -> ["a", "b"]. */
function parseList(value) {
	const items = String(value || '')
		.split(',')
		.map((item) => item.trim())
		.filter(Boolean);
	return items.filter((item, i) => items.indexOf(item) === i);
}

module.exports = { getEnv, parseBool, parseList };
