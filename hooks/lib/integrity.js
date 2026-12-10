/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Data integrity scan (bananasplit#59): what the write routes guarantee, checked against what is
// stored. Reports, never repairs. Run daily by the `integrityCheck` cron and on demand through
// GET /api/bananasplit/admin/integrity (superusers only). Contract: docs/api.md.

/**
 * Scans every group and returns `{ ok, checkedAt, groups, expenses, issues }`. An issue is
 * `{ type, groupId, expenseId, participantId, detail }` with `type` one of
 * - `owed-sum-mismatch`: the owed amounts of an expense do not add up to its amount;
 * - `foreign-participant`: the payer or a paid-for row is not a participant of the expense's group;
 * - `balances-not-zero`: the balances of a group (paid minus owed, per participant) do not sum to 0.
 */
function scan(app, now = new Date()) {
	const issues = [];
	const report = (type, groupId, expenseId, participantId, detail) => {
		issues.push({ type, groupId, expenseId, participantId, detail });
	};

	let expenseCount = 0;
	const groups = app.findRecordsByFilter('groups', '', '', 0, 0);
	for (const group of groups) {
		const members = new Set(
			app
				.findRecordsByFilter('participants', 'group = {:g}', '', 0, 0, { g: group.id })
				.map((participant) => participant.id)
		);

		const owedRows = new Map();
		for (const row of app.findRecordsByFilter(
			'expense_paid_for',
			'expense.group = {:g}',
			'',
			0,
			0,
			{
				g: group.id
			}
		)) {
			const list = owedRows.get(row.getString('expense')) || [];
			list.push(row);
			owedRows.set(row.getString('expense'), list);
		}

		const balances = new Map();
		const add = (participantId, delta) => {
			balances.set(participantId, (balances.get(participantId) || 0) + delta);
		};

		const expenses = app.findRecordsByFilter('expenses', 'group = {:g}', '', 0, 0, { g: group.id });
		for (const expense of expenses) {
			expenseCount++;
			const amount = expense.getInt('amount');
			const paidBy = expense.getString('paid_by');
			if (!members.has(paidBy)) {
				report('foreign-participant', group.id, expense.id, paidBy, 'paid_by is not in the group');
			}
			add(paidBy, amount);

			let owedSum = 0;
			for (const row of owedRows.get(expense.id) || []) {
				const participantId = row.getString('participant');
				const owed = row.getInt('amount');
				if (!members.has(participantId)) {
					report(
						'foreign-participant',
						group.id,
						expense.id,
						participantId,
						'paid-for participant is not in the group'
					);
				}
				owedSum += owed;
				add(participantId, -owed);
			}
			if (owedSum !== amount) {
				report(
					'owed-sum-mismatch',
					group.id,
					expense.id,
					'',
					`owed amounts add up to ${owedSum}, the amount is ${amount}`
				);
			}
		}

		let balanceSum = 0;
		balances.forEach((balance) => {
			balanceSum += balance;
		});
		if (balanceSum !== 0) {
			report('balances-not-zero', group.id, '', '', `balances add up to ${balanceSum}`);
		}
	}

	return {
		ok: issues.length === 0,
		checkedAt: now.toISOString(),
		groups: groups.length,
		expenses: expenseCount,
		issues
	};
}

/** Runs the scan and writes the outcome to the PocketBase log. */
function runIntegrityCheck(app) {
	const report = scan(app);
	const logger = app.logger();
	for (const issue of report.issues) {
		logger.warn(
			'integrity issue',
			'type',
			issue.type,
			'group',
			issue.groupId,
			'expense',
			issue.expenseId,
			'participant',
			issue.participantId,
			'detail',
			issue.detail
		);
	}
	logger.info(
		'integrity check finished',
		'groups',
		report.groups,
		'expenses',
		report.expenses,
		'issues',
		report.issues.length
	);
	return report;
}

module.exports = { scan, runIntegrityCheck };
