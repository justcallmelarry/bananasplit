import { getCurrencyFromGroup } from '../currency.js';

export const API_DOCS_URL = 'https://github.com/justcallmelarry/bananasplit/blob/main/docs/api.md';

export type ApiExampleInput = {
	baseUrl: string;
	groupId: string;
	currency: string;
	currencyCode?: string | null;
	participantNames: string[];
};

const shellQuote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

function sampleAmount(digits: number): string {
	return digits > 0 ? `12.${'5'.padEnd(digits, '0')}` : '12';
}

/** A curl pair that signs in and adds one expense, with credentials left as placeholders. */
export function apiExample(input: ApiExampleInput): string {
	const base = input.baseUrl.replace(/\/+$/, '');
	const names = input.participantNames.slice(0, 2);
	const body = {
		title: 'Coffee',
		amountDecimal: sampleAmount(
			getCurrencyFromGroup({
				currency: input.currency,
				currency_code: input.currencyCode
			}).decimal_digits
		),
		paidBy: names[0] ?? 'NAME',
		split: { mode: 'EVENLY', participants: names.length ? names : ['NAME'] },
		externalId: 'my-first-expense'
	};
	const signIn = JSON.stringify({ identity: 'YOUR_EMAIL', password: 'YOUR_PASSWORD' });
	return [
		`TOKEN=$(curl -s -X POST ${shellQuote(`${base}/api/collections/users/auth-with-password`)} \\`,
		`  -H 'content-type: application/json' \\`,
		`  -d ${shellQuote(signIn)} | jq -r .token)`,
		'',
		`curl -X POST ${shellQuote(`${base}/api/bananasplit/groups/${input.groupId}/expenses`)} \\`,
		`  -H "Authorization: $TOKEN" -H 'content-type: application/json' \\`,
		`  -d ${shellQuote(JSON.stringify(body))}`,
		''
	].join('\n');
}
