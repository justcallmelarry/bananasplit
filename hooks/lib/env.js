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

/**
 * `REQUIRE_EMAIL_VERIFICATION`: on unless it says `false`, `no`, `0` or `off` (any case), so a
 * typo never turns the protection off.
 */
function emailVerificationRequired() {
	const raw = getEnv('REQUIRE_EMAIL_VERIFICATION');
	return raw === undefined || !['false', 'no', '0', 'off'].includes(raw.toLowerCase());
}

module.exports = { emailVerificationRequired, getEnv, parseBool };
