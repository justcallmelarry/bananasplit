/**
 * Validation limits shared by the client schemas (schemas.ts) and the server write routes.
 * Dependency-free so it can be compiled for the PocketBase hooks. Amounts are minor units.
 */

/** `users.name` and `users.password` in the users migration; PocketBase caps passwords at 71. */
export const USER_NAME = { min: 1, max: 50 } as const;
export const PASSWORD = { min: 8, max: 71 } as const;

export const GROUP_NAME = { min: 2, max: 50 } as const;
export const GROUP_INFORMATION_MAX = 10_000;
export const GROUP_CURRENCY = { min: 1, max: 5 } as const;
export const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;
export const PARTICIPANT_NAME = { min: 2, max: 50 } as const;
export const GROUP_PARTICIPANTS = { min: 1, max: 100 } as const;

export const EXPENSE_TITLE = { min: 2, max: 200 } as const;
export const EXPENSE_NOTES_MAX = 5_000;
/** 10,000,000.00 in a two-decimal currency; applies to the absolute value. */
export const MAX_AMOUNT_MINOR = 10_000_000_00;
export const EXPENSE_PAID_FOR = { min: 1, max: 100 } as const;
export const EXPENSE_DOCUMENTS_MAX = 100;

/** Share weights are stored as integers scaled by 100: 1 share = 100, 33.33 % = 3333. */
export const SHARE_SCALE_DIGITS = 2;
export const EVEN_SHARE = 100;
export const PERCENT_TOTAL = 10_000;

export const RECORD_ID_MAX = 15;

/**
 * Text length as PocketBase's text fields count it: characters (code points), not UTF-16 units,
 * so "🦄" is 1 long. Use it for any limit a PocketBase field also enforces.
 */
export function textLength(value: string): number {
	let n = 0;
	for (const _ of value) n++;
	return n;
}

/** Whether `value` is a `YYYY-MM-DD` date that exists on the calendar (not 2026-02-31). */
export function isCalendarDate(value: string): boolean {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!match) return false;
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const date = new Date(Date.UTC(year, month - 1, day));
	return (
		date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
	);
}
