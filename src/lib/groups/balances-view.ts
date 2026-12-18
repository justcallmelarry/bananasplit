import type { Balances, Reimbursement } from '../balances.js';
import type { Currency } from '../currency.js';
import { m } from '../i18n/index.svelte.js';
import { formatMoney, type MoneyFormatOptions } from '../money.js';
import { MAX_AMOUNT_MINOR } from '../rules.js';

export type BalanceRow = {
	participantId: string;
	name: string;
	/** Minor units: positive is owed money, negative owes. */
	total: number;
	/** Length of the bar as a share of the largest balance, 0 to 100. */
	barPercent: number;
};

/** One row per participant, in the given order, including those with nothing to settle. */
export function balanceRows(
	balances: Balances,
	participants: readonly { id: string; name: string }[]
): BalanceRow[] {
	const totals = participants.map(({ id }) => balances[id]?.total ?? 0);
	const largest = Math.max(0, ...totals.map(Math.abs));
	return participants.map(({ id, name }, i) => ({
		participantId: id,
		name,
		total: totals[i],
		barPercent: largest === 0 ? 0 : (Math.abs(totals[i]) / largest) * 100
	}));
}

/** The expense form's query for paying a suggestion: `reimbursement=yes&from&to&amount` (minor units). */
export function reimbursementQuery({ from, to, amount }: Reimbursement): string {
	return new URLSearchParams({ reimbursement: 'yes', from, to, amount: String(amount) }).toString();
}

/**
 * The reimbursement a create-form URL asks for, or null when the parameters are missing, name
 * someone who is not in the group, or carry an amount that is not a positive whole number.
 */
export function reimbursementFromQuery(
	params: Pick<URLSearchParams, 'get'>,
	participantIds: readonly string[]
): Reimbursement | null {
	if (params.get('reimbursement') !== 'yes') return null;
	const from = params.get('from');
	const to = params.get('to');
	const raw = params.get('amount');
	if (!from || !to || from === to || raw === null || !/^\d+$/.test(raw)) return null;
	if (!participantIds.includes(from) || !participantIds.includes(to)) return null;
	const amount = Number(raw);
	if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_AMOUNT_MINOR) return null;
	return { from, to, amount };
}

/**
 * The balances and suggested reimbursements as plain text, to paste into a chat (bananasplit#166).
 * Words follow the interface language, amounts the regional format. `url`, the group's balances
 * page, ends it for the members who will open it.
 */
export function balancesText({
	groupName,
	rows,
	suggestions,
	currency,
	moneyOptions,
	url
}: {
	groupName: string;
	rows: readonly BalanceRow[];
	suggestions: readonly Reimbursement[];
	currency: Currency;
	moneyOptions: MoneyFormatOptions;
	url?: string;
}): string {
	const money = (amount: number) => formatMoney(amount, currency, moneyOptions);
	const names = new Map(rows.map((r) => [r.participantId, r.name]));
	const lines = [m('BalancesView.text.heading', { group: groupName })];
	for (const row of rows) {
		const direction = row.total > 0 ? 'owed' : row.total < 0 ? 'owes' : 'settled';
		lines.push(
			m('BalancesView.text.balance', {
				name: row.name,
				direction,
				amount: money(Math.abs(row.total))
			})
		);
	}
	lines.push('');
	if (suggestions.length === 0) {
		lines.push(m('BalancesView.text.settled'));
	} else {
		lines.push(m('BalancesView.text.reimbursements'));
		for (const s of suggestions) {
			lines.push(
				m('BalancesView.text.reimbursement', {
					from: names.get(s.from) ?? '',
					to: names.get(s.to) ?? '',
					amount: money(s.amount)
				})
			);
		}
	}
	if (url) lines.push('', url);
	return lines.join('\n');
}
