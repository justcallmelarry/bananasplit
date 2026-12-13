import { getCurrencyFromGroup, type Currency } from '../currency.js';
import type { GroupRow, ParticipantRow, SummaryRow } from '../db/types.js';

export type GroupBalance = {
	groupId: string;
	name: string;
	/** Minor units of the group's currency; positive when the user is owed money. */
	balance: number;
};

export type CurrencyBalance = {
	/** The ISO code, or the symbol of a custom currency, with a marker so the two never meet. */
	key: string;
	currency: Currency;
	/** Net over the groups in this currency, in its minor units. */
	total: number;
	/** The groups with something to settle, the largest amount first. */
	groups: GroupBalance[];
};

export type GlobalBalanceInput = {
	userId: string;
	groups: readonly GroupRow[];
	participants: readonly Pick<ParticipantRow, 'group' | 'user'>[];
	/** The server's balance per group, from the last overview sync. */
	summaries: readonly Pick<SummaryRow, 'group' | 'balance'>[];
	/** Balances computed from the expenses on this device, by group; they win over the server's. */
	local: ReadonlyMap<string, number>;
};

/**
 * What the user owes or is owed in each currency, never added across currencies. A group counts
 * when it is not scheduled for deletion or archived, the user has a participant in it and its balance is
 * known: from the device's own expenses when it holds them, otherwise from the server's figure.
 * Currencies and groups that are settled up are left out, so an empty answer means nothing to show.
 */
export function buildGlobalBalance(input: GlobalBalanceInput): CurrencyBalance[] {
	const linked = new Set(
		input.participants.filter((p) => p.user === input.userId).map((p) => p.group)
	);
	const server = new Map(input.summaries.map((s) => [s.group, s.balance]));
	const byCurrency = new Map<string, CurrencyBalance>();

	for (const group of input.groups) {
		if (group.delete_at || group.archived_at || !linked.has(group.id)) continue;
		const balance = input.local.get(group.id) ?? server.get(group.id);
		if (balance === undefined || balance === null) continue;
		const key = group.currency_code || `custom:${group.currency}`;
		let entry = byCurrency.get(key);
		if (!entry) {
			entry = { key, currency: getCurrencyFromGroup(group), total: 0, groups: [] };
			byCurrency.set(key, entry);
		}
		entry.total += balance;
		if (balance !== 0) entry.groups.push({ groupId: group.id, name: group.name, balance });
	}

	return [...byCurrency.values()]
		.filter((entry) => entry.groups.length > 0)
		.map((entry) => ({
			...entry,
			groups: entry.groups.sort(
				(a, b) =>
					Math.abs(b.balance) - Math.abs(a.balance) ||
					a.name.localeCompare(b.name) ||
					a.groupId.localeCompare(b.groupId)
			)
		}))
		.sort((a, b) => a.key.localeCompare(b.key));
}
