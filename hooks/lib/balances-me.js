/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// The caller's balance in each of their groups (bananasplit#38), summed from the stored amounts
// only: what their participant paid, minus what the expenses make it owe. Contract: docs/api.md.

const MEMBER_OF = 'EXISTS (SELECT 1 FROM json_each(g.members) WHERE json_each.value = {:u})';

/**
 * `[{ groupId, groupName, currency, currencyCode, balance }]` for every group the caller is a
 * member of and has a participant in, leaving out groups scheduled for deletion and archived ones. `balance` is in
 * minor units of the group's currency: positive when the caller is owed money. Reimbursements count
 * like any other expense, as in the balances page.
 */
function myBalances(app, userId) {
	const rows = arrayOf(
		new DynamicModel({
			groupId: '',
			groupName: '',
			currency: '',
			currencyCode: '',
			balance: 0
		})
	);
	app
		.db()
		.newQuery(
			`SELECT p."group" AS groupId, g.name AS groupName, g.currency AS currency,
			        g.currency_code AS currencyCode,
			        COALESCE((SELECT SUM(e.amount) FROM expenses e
			                   WHERE e.paid_by = p.id AND COALESCE(e.deleted_at, '') = ''), 0)
			        - COALESCE((SELECT SUM(pf.amount) FROM expense_paid_for pf
			                     JOIN expenses e ON e.id = pf.expense
			                     WHERE pf.participant = p.id AND COALESCE(e.deleted_at, '') = ''), 0)
			        AS balance
			 FROM participants p JOIN groups g ON g.id = p."group"
			 WHERE p.user = {:u} AND ${MEMBER_OF} AND (g.delete_at = '' OR g.delete_at IS NULL)
			   AND (g.archived_at = '' OR g.archived_at IS NULL)`
		)
		.bind({ u: userId })
		.all(rows);
	return rows.map((row) => ({
		groupId: row.groupId,
		groupName: row.groupName,
		currency: row.currency,
		currencyCode: row.currencyCode,
		balance: row.balance
	}));
}

module.exports = { myBalances };
