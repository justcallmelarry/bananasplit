// Writes a group's expenses to stdout as CSV, newest first, paging through
// GET /api/bananasplit/groups/{groupId}/expenses. Node 22 or later, no dependencies:
//
//   BANANASPLIT_URL=http://localhost:8090 BANANASPLIT_EMAIL=bot@example.com \
//   BANANASPLIT_PASSWORD=... BANANASPLIT_GROUP="Trip" node examples/export-csv.mjs [from] [to]
//
// from and to (YYYY-MM-DD) limit the dates. The columns are the ones the importers read, so the
// file imports into another group; split names who has a share, not how big it is.

const {
	BANANASPLIT_URL: url,
	BANANASPLIT_EMAIL: email,
	BANANASPLIT_PASSWORD: password
} = process.env;
const groupRef = process.env.BANANASPLIT_GROUP;
if (!url || !email || !password || !groupRef) {
	console.error(
		'Set BANANASPLIT_URL, BANANASPLIT_EMAIL, BANANASPLIT_PASSWORD and BANANASPLIT_GROUP.'
	);
	process.exit(2);
}
const [from, to] = process.argv.slice(2);

async function call(path, token) {
	const response = await fetch(`${url}${path}`, {
		method: token ? 'GET' : 'POST',
		headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) },
		body: token ? undefined : JSON.stringify({ identity: email, password })
	});
	const text = await response.text();
	return { status: response.status, body: text ? JSON.parse(text) : null };
}

const session = await call('/api/collections/users/auth-with-password');
if (session.status !== 200) {
	console.error(`Sign-in failed (${session.status}): ${session.body?.message}`);
	process.exit(1);
}
const token = session.body.token;

const me = await call('/api/bananasplit/me', token);
const group = me.body.groups.find((g) => g.id === groupRef || g.name === groupRef);
if (!group) {
	console.error(
		`No group "${groupRef}". You are in: ${me.body.groups.map((g) => g.name).join(', ')}`
	);
	process.exit(1);
}
const names = new Map(group.participants.map((p) => [p.id, p.name]));

function decimal(minor) {
	const digits = group.decimalDigits;
	const sign = minor < 0 ? '-' : '';
	const text = String(Math.abs(minor)).padStart(digits + 1, '0');
	return digits ? `${sign}${text.slice(0, -digits)}.${text.slice(-digits)}` : `${sign}${text}`;
}

const cell = (value) => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
const lines = ['date,description,amount,payer,split'];

let cursor = null;
do {
	const query = new URLSearchParams({ limit: '200' });
	if (cursor) query.set('cursor', cursor);
	if (from) query.set('from', from);
	if (to) query.set('to', to);
	const page = await call(`/api/bananasplit/groups/${group.id}/expenses?${query}`, token);
	if (page.status !== 200) {
		console.error(`Listing failed (${page.status}):`, JSON.stringify(page.body));
		process.exit(1);
	}
	for (const expense of page.body.items) {
		const owing = new Set(
			(expense.expand?.expense_paid_for_via_expense ?? []).map((row) => row.participant)
		);
		const split = group.participants
			.filter((p) => owing.has(p.id))
			.map((p) => p.name)
			.join(';');
		lines.push(
			[
				expense.expense_date,
				expense.title,
				decimal(expense.amount),
				names.get(expense.paid_by),
				split
			]
				.map((value) => cell(value ?? ''))
				.join(',')
		);
	}
	cursor = page.body.nextCursor;
} while (cursor);

console.log(lines.join('\n'));
