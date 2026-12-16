import type { PrefsRow } from '../db/types.js';

/**
 * What a member can be notified about in a group (bananasplit#159). "Mine" is an expense the
 * member paid or is part of. The account holds the defaults and a group can have its own set
 * (`push_custom`); `hooks/lib/push.js` applies the same fields on the server.
 */
export const PUSH_CATEGORIES = [
	'expensesMine',
	'expensesOthers',
	'reimbursementsMine',
	'reimbursementsOthers',
	'members'
] as const;
export type PushCategory = (typeof PUSH_CATEGORIES)[number];

export type PushPrefsFields = Pick<
	PrefsRow,
	| 'push_expenses_mine_off'
	| 'push_expenses_others_off'
	| 'push_reimbursements_mine_off'
	| 'push_reimbursements_others_on'
	| 'push_members_off'
>;

/** Each field holds the change from the default, so `on` says what `true` in it means. */
const FIELDS: Record<PushCategory, { field: keyof PushPrefsFields; on: boolean }> = {
	expensesMine: { field: 'push_expenses_mine_off', on: false },
	expensesOthers: { field: 'push_expenses_others_off', on: false },
	reimbursementsMine: { field: 'push_reimbursements_mine_off', on: false },
	reimbursementsOthers: { field: 'push_reimbursements_others_on', on: true },
	members: { field: 'push_members_off', on: false }
};

/** Whether the category is notified; no preferences row means the defaults. */
export function pushEnabled(prefs: PushPrefsFields | null | undefined, category: PushCategory) {
	const { field, on } = FIELDS[category];
	const stored = prefs?.[field] ?? false;
	return on ? stored : !stored;
}

/** The fields alone, untouched ones false, e.g. to copy the defaults into a group's own set. */
export function pushFields(source: Partial<PushPrefsFields> | null | undefined): PushPrefsFields {
	return Object.fromEntries(
		Object.values(FIELDS).map(({ field }) => [field, source?.[field] === true])
	) as PushPrefsFields;
}

/** The preferences change that turns the category on or off. */
export function pushPatch(category: PushCategory, enabled: boolean): Partial<PushPrefsFields> {
	const { field, on } = FIELDS[category];
	return { [field]: on ? enabled : !enabled };
}
