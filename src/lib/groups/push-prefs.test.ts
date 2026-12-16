import { describe, expect, it } from 'vitest';
import {
	PUSH_CATEGORIES,
	pushEnabled,
	pushFields,
	pushPatch,
	type PushPrefsFields
} from './push-prefs.js';

const none: PushPrefsFields = {
	push_expenses_mine_off: false,
	push_expenses_others_off: false,
	push_reimbursements_mine_off: false,
	push_reimbursements_others_on: false,
	push_members_off: false
};

describe('push preferences', () => {
	it("has everything on by default except other people's reimbursements", () => {
		for (const prefs of [undefined, null, none]) {
			expect(PUSH_CATEGORIES.filter((c) => pushEnabled(prefs, c))).toEqual([
				'expensesMine',
				'expensesOthers',
				'reimbursementsMine',
				'members'
			]);
		}
	});

	it('turns each category on and off through its own field', () => {
		for (const category of PUSH_CATEGORIES) {
			for (const enabled of [true, false]) {
				const prefs = { ...none, ...pushPatch(category, enabled) };
				expect(pushEnabled(prefs, category)).toBe(enabled);
				expect(Object.keys(pushPatch(category, enabled))).toHaveLength(1);
			}
		}
		expect(pushPatch('reimbursementsOthers', true)).toEqual({
			push_reimbursements_others_on: true
		});
		expect(pushPatch('expensesMine', false)).toEqual({ push_expenses_mine_off: true });
	});

	it('copies only the notification fields, untouched ones as false', () => {
		expect(pushFields({ push_members_off: true, name: 'Ada' } as Partial<PushPrefsFields>)).toEqual(
			{ ...none, push_members_off: true }
		);
		expect(pushFields(null)).toEqual(none);
	});
});
