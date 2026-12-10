/// <reference path="../../pocketbase/pb_data/types.d.ts" />

/** Today in the server's timezone (`TZ`): expense dates are shown as stored, never converted. */
function today() {
	const now = new Date();
	const pad = (n) => String(n).padStart(2, '0');
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

module.exports = { today };
