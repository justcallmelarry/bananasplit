// Signs in, creates one expense with an external id, then sends it again to show that a re-run
// is safe. Node 22 or later, no dependencies:
//
//   BANANASPLIT_URL=http://localhost:8090 BANANASPLIT_EMAIL=bot@example.com \
//   BANANASPLIT_PASSWORD=... BANANASPLIT_GROUP="Trip" node examples/create-expense.mjs
//
// BANANASPLIT_GROUP is a group's name or id. Participants are named in the request, so the script
// needs no ids but that.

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

async function call(path, { method = 'GET', token, body } = {}) {
	const response = await fetch(`${url}${path}`, {
		method,
		headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const text = await response.text();
	return { status: response.status, body: text ? JSON.parse(text) : null };
}

// Sign in once and keep the token: a script that signs in on every call hits the rate limit.
const session = await call('/api/collections/users/auth-with-password', {
	method: 'POST',
	body: { identity: email, password }
});
if (session.status !== 200) {
	console.error(`Sign-in failed (${session.status}): ${session.body?.message}`);
	process.exit(1);
}
const token = session.body.token;

const me = await call('/api/bananasplit/me', { token });
const group = me.body.groups.find((g) => g.id === groupRef || g.name === groupRef);
if (!group) {
	console.error(
		`No group "${groupRef}". You are in: ${me.body.groups.map((g) => g.name).join(', ')}`
	);
	process.exit(1);
}
const people = group.participants.map((p) => p.name);

const expense = {
	externalSource: 'example',
	externalId: 'coffee-2026-09-01',
	expenseDate: '2026-09-01',
	title: 'Coffee',
	amountDecimal: '3.80',
	paidBy: people[0],
	split: { mode: 'EVENLY', participants: people }
};

for (const attempt of ['first', 'second']) {
	const result = await call(`/api/bananasplit/groups/${group.id}/expenses`, {
		method: 'POST',
		token,
		body: expense
	});
	if (result.status >= 400) {
		console.error(`${attempt} request failed (${result.status}):`, JSON.stringify(result.body));
		process.exit(1);
	}
	console.log(`${attempt} request: ${result.body.status}`); // created, then exists
}
