// Imports a bank-export-like CSV into a group. Safe to run again: every row gets a key from a hash
// of its content, so a second run finds each expense that exists and creates nothing. Node 22.18
// or later runs TypeScript directly, no dependencies:
//
//   BANANASPLIT_URL=http://localhost:8090 BANANASPLIT_EMAIL=bot@example.com \
//   BANANASPLIT_PASSWORD=... BANANASPLIT_GROUP="Trip" \
//   node examples/import-csv.ts examples/sample-expenses.csv
//
// Columns: date (YYYY-MM-DD), description, amount (a decimal like 12.30), payer (a participant's
// name), split (names separated by ";", or empty for everyone in the group).
//
// Rows that cannot be imported are reported and skipped. The exit code is 1 if any failed.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

type Json = Record<string, any>;

const url = process.env.BANANASPLIT_URL;
const email = process.env.BANANASPLIT_EMAIL;
const password = process.env.BANANASPLIT_PASSWORD;
const groupRef = process.env.BANANASPLIT_GROUP;
const file = process.argv[2];
if (!url || !email || !password || !groupRef || !file) {
	console.error(
		'Usage: BANANASPLIT_URL=… BANANASPLIT_EMAIL=… BANANASPLIT_PASSWORD=… BANANASPLIT_GROUP=… node import-csv.ts file.csv'
	);
	process.exit(2);
}

const SOURCE = 'csv-import';

/** Rows of a CSV with quoted fields, doubled quotes and newlines inside quotes. */
function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (quoted) {
			if (char === '"' && text[i + 1] === '"') {
				field += '"';
				i++;
			} else if (char === '"') quoted = false;
			else field += char;
		} else if (char === '"') quoted = true;
		else if (char === ',') {
			row.push(field);
			field = '';
		} else if (char === '\n' || char === '\r') {
			if (char === '\r' && text[i + 1] === '\n') i++;
			row.push(field);
			field = '';
			if (row.some((cell) => cell !== '')) rows.push(row);
			row = [];
		} else field += char;
	}
	row.push(field);
	if (row.some((cell) => cell !== '')) rows.push(row);
	return rows;
}

async function call(path: string, init: { method?: string; token?: string; body?: Json } = {}) {
	const response = await fetch(`${url}${path}`, {
		method: init.method ?? 'GET',
		headers: {
			'content-type': 'application/json',
			...(init.token ? { authorization: init.token } : {})
		},
		body: init.body === undefined ? undefined : JSON.stringify(init.body)
	});
	const text = await response.text();
	return { status: response.status, body: (text ? JSON.parse(text) : null) as Json | null };
}

/** Network errors, 429 and 5xx are retried with the same key: a retry cannot create a duplicate. */
async function withRetry(path: string, init: Parameters<typeof call>[1]) {
	for (let attempt = 1; ; attempt++) {
		try {
			const result = await call(path, init);
			if ((result.status === 429 || result.status >= 500) && attempt < 4) {
				await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
				continue;
			}
			return result;
		} catch (error) {
			if (attempt >= 4) throw error;
			await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
		}
	}
}

const session = await call('/api/collections/users/auth-with-password', {
	method: 'POST',
	body: { identity: email, password }
});
if (session.status !== 200) {
	console.error(`Sign-in failed (${session.status}): ${session.body?.message}`);
	process.exit(1);
}
const token: string = session.body!.token;

const me = await call('/api/bananasplit/me', { token });
const group = me.body!.groups.find((g: Json) => g.id === groupRef || g.name === groupRef);
if (!group) {
	console.error(`No group "${groupRef}".`);
	process.exit(1);
}
const everyone: string[] = group.participants.map((p: Json) => p.name);

const [header, ...rows] = parseCsv(readFileSync(file, 'utf8'));
const column = (name: string) => header.map((h) => h.trim().toLowerCase()).indexOf(name);
const columns = Object.fromEntries(
	['date', 'description', 'amount', 'payer', 'split'].map((name) => [name, column(name)])
);
if (Object.values(columns).some((index) => index < 0)) {
	console.error('The first row must have the columns: date, description, amount, payer, split.');
	process.exit(2);
}

const counts = { created: 0, exists: 0, updated: 0, failed: 0 };
const seen = new Map<string, number>();

for (const [index, row] of rows.entries()) {
	const cell = (name: string) => (row[columns[name]] ?? '').trim();
	const content = ['date', 'description', 'amount', 'payer', 'split'].map(cell).join('|');
	// Two identical rows (the same coffee twice in a day) get different keys by their order.
	const occurrence = (seen.get(content) ?? 0) + 1;
	seen.set(content, occurrence);
	const externalId = `${createHash('sha256').update(content).digest('hex').slice(0, 16)}-${occurrence}`;

	const people = cell('split')
		? cell('split')
				.split(';')
				.map((name) => name.trim())
		: everyone;
	const result = await withRetry(`/api/bananasplit/groups/${group.id}/expenses`, {
		method: 'POST',
		token,
		body: {
			externalSource: SOURCE,
			externalId,
			expenseDate: cell('date'),
			title: cell('description'),
			amountDecimal: cell('amount'),
			paidBy: cell('payer'),
			split: { mode: 'EVENLY', participants: people }
		}
	});

	if (result.status >= 400) {
		counts.failed++;
		console.error(
			`row ${index + 2}: ${result.status} ${JSON.stringify(result.body?.data ?? result.body)}`
		);
	} else {
		counts[result.body!.status as 'created' | 'exists' | 'updated']++;
	}
}

console.log(`created ${counts.created}, already there ${counts.exists}, failed ${counts.failed}`);
process.exit(counts.failed > 0 ? 1 : 0);
