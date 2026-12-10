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

module.exports = { getEnv, parseBool };
