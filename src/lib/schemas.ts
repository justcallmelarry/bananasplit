import './zod-config.js';
import * as z from 'zod';
import { getCurrency, type Currency } from './currency.js';
import {
	parseDecimalInput,
	parseMoneyInput,
	parseRateInput,
	type ParseMoneyError
} from './money.js';
import {
	CURRENCY_CODE_PATTERN,
	EXPENSE_DOCUMENTS_MAX,
	EXPENSE_NOTES_MAX,
	EXPENSE_PAID_FOR,
	EXPENSE_TITLE,
	GROUP_CURRENCY,
	GROUP_INFORMATION_MAX,
	GROUP_NAME,
	GROUP_PARTICIPANTS,
	isCalendarDate,
	MAX_AMOUNT_MINOR,
	PARTICIPANT_NAME,
	PERCENT_TOTAL,
	RECORD_ID_MAX,
	SHARE_SCALE_DIGITS,
	textLength
} from './rules.js';
import { normalizeShare } from './shares.js';
import { MAX_TOTAL_WEIGHT } from './splits/index.js';
import { RECURRENCE_RULES, SPLIT_MODES, type SplitMode } from './types.js';
import { recurrenceEndError } from './validation/expense-input.js';

// Issue messages are i18n keys (Spliit's, plus tooManyDecimals, invalidDate, currencyCode).

const recordId = z.string().min(1, 'invalid').max(RECORD_ID_MAX, 'invalid');

/** Trimmed text within PocketBase's character limits; `keys` are the i18n messages. */
function limitedText(
	{ min, max }: { min: number; max: number },
	keys: { min: string; max: string }
) {
	return z
		.string()
		.trim()
		.refine((s) => textLength(s) >= min, keys.min)
		.refine((s) => textLength(s) <= max, keys.max);
}

const groupObject = z.object({
	name: limitedText(GROUP_NAME, { min: 'min2', max: 'max50' }),
	information: z
		.string()
		.refine((s) => textLength(s) <= GROUP_INFORMATION_MAX, 'max10000')
		.optional(),
	currency: limitedText(GROUP_CURRENCY, { min: 'min1', max: 'max5' }),
	currencyCode: z
		.union([z.string().regex(CURRENCY_CODE_PATTERN, 'currencyCode'), z.literal('')])
		.nullish(),
	participants: z
		.array(
			z.object({
				id: recordId.optional(),
				name: limitedText(PARTICIPANT_NAME, { min: 'min2', max: 'max50' })
			})
		)
		.min(GROUP_PARTICIPANTS.min, 'min1')
		.max(GROUP_PARTICIPANTS.max, 'max100')
});

/** The group's own fields, which group settings edit; participants have their own requests. */
export const groupDetailsSchema = groupObject.omit({ participants: true });
export type GroupDetailsValues = z.output<typeof groupDetailsSchema>;

/** The name of one participant, as added or renamed in group settings. */
export const participantNameSchema = z.object({
	name: limitedText(PARTICIPANT_NAME, { min: 'min2', max: 'max50' })
});

export const groupFormSchema = groupObject.superRefine(({ participants }, ctx) => {
	// Case-insensitive, like the participants (group, name) unique index.
	const seen = new Set<string>();
	participants.forEach(({ name }, i) => {
		const key = name.toLowerCase();
		if (seen.has(key)) {
			ctx.addIssue({
				code: 'custom',
				message: 'duplicateParticipantName',
				path: ['participants', i, 'name']
			});
		}
		seen.add(key);
	});
});

export type GroupFormValues = z.output<typeof groupFormSchema>;

/**
 * Joining a group through an invite: claim an unlinked participant or add a new one, exactly one
 * of the two. Duplicate names and taken participants are only known to the server.
 */
export const joinGroupSchema = z
	.object({
		participantId: recordId.optional(),
		newParticipantName: limitedText(PARTICIPANT_NAME, { min: 'min2', max: 'max50' }).optional(),
		/** Join as a member with no participant, like an account kept for the API. */
		noParticipant: z.literal(true).optional()
	})
	.refine(
		(v) =>
			[v.participantId, v.newParticipantName, v.noParticipant].filter((x) => x !== undefined)
				.length === 1,
		{ message: 'chooseParticipant' }
	);

export type JoinGroupValues = z.output<typeof joinGroupSchema>;

export type ExpenseSchemaContext = {
	/** The group currency: `amount` and BY_AMOUNT shares are in its minor units. */
	currency: Currency;
	/** The user's regional format, for parsing typed numbers. */
	formatLocale?: string;
};

const PARSE_ERROR_KEYS: Record<ParseMoneyError, string> = {
	empty: 'amountRequired',
	invalid: 'invalidNumber',
	'too-precise': 'tooManyDecimals',
	'too-large': 'amountTenMillion'
};

/** Typed text is parsed with the format locale; a number is already in minor units. */
function parseAmount(
	value: string | number,
	currency: Currency,
	formatLocale: string | undefined
): { ok: true; amount: number } | { ok: false; message: string } {
	if (typeof value === 'number') {
		return Number.isSafeInteger(value)
			? { ok: true, amount: value }
			: { ok: false, message: 'invalidNumber' };
	}
	const result = parseMoneyInput(value, currency, { formatLocale });
	return result.ok ? result : { ok: false, message: PARSE_ERROR_KEYS[result.error] };
}

function checkAmount(amount: number): string | null {
	if (amount === 0) return 'amountNotZero';
	if (Math.abs(amount) > MAX_AMOUNT_MINOR) return 'amountTenMillion';
	return null;
}

function localDateString(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const blankToUndefined = z.literal('').transform(() => undefined);

/**
 * The expense form schema for a group. Output amounts are integer minor units and `paidFor`
 * shares are the stored weights (see `normalizeShare`).
 */
export function expenseFormSchema({ currency, formatLocale }: ExpenseSchemaContext) {
	const shareInput = z.union([z.number(), z.string()]);

	return z
		.object({
			expenseDate: z
				.union([z.string().refine(isCalendarDate, 'invalidDate'), z.date()])
				.transform((value) => (typeof value === 'string' ? value : localDateString(value))),
			title: z
				.string({ error: (issue) => (issue.input === undefined ? 'titleRequired' : undefined) })
				.trim()
				.refine((s) => textLength(s) >= EXPENSE_TITLE.min, 'min2')
				.refine((s) => textLength(s) <= EXPENSE_TITLE.max, 'max200'),
			category: z.union([recordId, z.literal('')]).default(''),
			amount: z
				.union([z.number(), z.string()], {
					error: (issue) => (issue.input === undefined ? 'amountRequired' : undefined)
				})
				.transform((value, ctx) => {
					const parsed = parseAmount(value, currency, formatLocale);
					const message = parsed.ok ? checkAmount(parsed.amount) : parsed.message;
					if (message) {
						ctx.addIssue({ code: 'custom', message });
						return z.NEVER;
					}
					return (parsed as { amount: number }).amount;
				}),
			originalAmount: z.union([blankToUndefined, z.number(), z.string()]).optional(),
			originalCurrency: z
				.union([z.string().regex(CURRENCY_CODE_PATTERN, 'currencyCode'), z.literal('')])
				.nullish(),
			conversionRate: z
				.union([z.number(), z.string()])
				.optional()
				.transform((value, ctx) => {
					if (typeof value !== 'string') return value;
					if (value.trim() === '') return undefined;
					const parsed = parseRateInput(value, formatLocale);
					if (!parsed.ok) {
						ctx.addIssue({ code: 'custom', message: 'invalidNumber' });
						return z.NEVER;
					}
					return parsed.rate;
				})
				.refine((rate) => rate === undefined || rate > 0, 'ratePositive'),
			paidBy: z
				.string({ error: (issue) => (issue.input === undefined ? 'paidByRequired' : undefined) })
				.min(1, 'paidByRequired')
				.max(RECORD_ID_MAX, 'invalid'),
			paidFor: z
				.array(
					z.object({
						participant: recordId,
						// The amount in the original currency when splitting by amount abroad; not saved.
						originalAmount: z.string().optional(),
						shares: shareInput
					})
				)
				.min(EXPENSE_PAID_FOR.min, 'paidForMin1')
				.max(EXPENSE_PAID_FOR.max, 'max100')
				.superRefine((paidFor, ctx) => {
					const seen = new Set<string>();
					paidFor.forEach(({ participant }, i) => {
						if (seen.has(participant)) {
							ctx.addIssue({
								code: 'custom',
								message: 'duplicateParticipant',
								path: [i, 'participant']
							});
						}
						seen.add(participant);
					});
					paidFor.forEach(({ shares }, i) => {
						const value =
							typeof shares === 'number'
								? Number.isSafeInteger(shares)
									? { ok: true as const, amount: shares }
									: { ok: false as const }
								: shares.trim() === ''
									? { ok: true as const, amount: 0 }
									: parseDecimalInput(shares, SHARE_SCALE_DIGITS, {
											formatLocale,
											round: true,
											strip: ['%']
										});
						if (!value.ok) {
							ctx.addIssue({ code: 'custom', message: 'invalidNumber', path: [i, 'shares'] });
						} else if (value.amount <= 0) {
							ctx.addIssue({ code: 'custom', message: 'noZeroShares' });
						}
					});
				}),
			splitMode: z.enum(SPLIT_MODES).default('EVENLY'),
			saveDefaultSplittingOptions: z.boolean().default(false),
			isReimbursement: z.boolean().default(false),
			documents: z.array(recordId).max(EXPENSE_DOCUMENTS_MAX, 'max100').default([]),
			notes: z
				.string()
				.refine((s) => textLength(s) <= EXPENSE_NOTES_MAX, 'max5000')
				.optional(),
			recurrenceRule: z.enum(RECURRENCE_RULES).default('NONE'),
			/** The last day the series may make an occurrence on (bananasplit#164); '' for never. */
			recurrenceEndDate: z
				.string()
				.nullable()
				.default('')
				.transform((value) => value ?? '')
		})
		.superRefine((expense, ctx) => {
			const shares = (mode: SplitMode) =>
				expense.paidFor.map(({ shares }) =>
					normalizeShare(mode, shares, { currency, formatLocale })
				);

			if (expense.splitMode === 'BY_AMOUNT' && typeof expense.amount === 'number') {
				// An emptied or half-typed share is reported on its own; it does not break the sum.
				// Shares are magnitudes: an income's are typed positive like an expense's.
				const sum = shares('BY_AMOUNT').reduce((acc, r) => acc + (r.ok ? r.shares : 0), 0);
				if (sum !== Math.abs(expense.amount)) {
					ctx.addIssue({ code: 'custom', message: 'amountSum', path: ['paidFor'] });
				}
			}
			if (expense.splitMode === 'BY_SHARES') {
				const sum = shares('BY_SHARES').reduce((acc, r) => acc + (r.ok ? r.shares : 0), 0);
				if (sum > MAX_TOTAL_WEIGHT) {
					ctx.addIssue({ code: 'custom', message: 'sharesTooLarge', path: ['paidFor'] });
				}
			}
			if (expense.splitMode === 'BY_PERCENTAGE') {
				const sum = shares('BY_PERCENTAGE').reduce((acc, r) => acc + (r.ok ? r.shares : 0), 0);
				if (sum !== PERCENT_TOTAL) {
					ctx.addIssue({ code: 'custom', message: 'percentageSum', path: ['paidFor'] });
				}
			}
			const hasOriginalCurrency = Boolean(expense.originalCurrency);
			if (
				expense.originalAmount !== undefined ||
				hasOriginalCurrency ||
				expense.conversionRate !== undefined
			) {
				if (expense.originalAmount === undefined) {
					ctx.addIssue({
						code: 'custom',
						message: 'originalAmountRequired',
						path: ['originalAmount']
					});
				}
				if (!hasOriginalCurrency) {
					ctx.addIssue({
						code: 'custom',
						message: 'originalCurrencyRequired',
						path: ['originalCurrency']
					});
				}
				if (expense.conversionRate === undefined) {
					ctx.addIssue({
						code: 'custom',
						message: 'conversionRateRequired',
						path: ['conversionRate']
					});
				}
			}
			if (expense.recurrenceRule !== 'NONE' && expense.recurrenceEndDate) {
				const message = recurrenceEndError(
					expense.recurrenceEndDate,
					expense.recurrenceRule,
					expense.expenseDate
				);
				if (message) {
					ctx.addIssue({ code: 'custom', message, path: ['recurrenceEndDate'] });
				}
			}
			if (hasOriginalCurrency && expense.originalCurrency === currency.code) {
				ctx.addIssue({ code: 'custom', message: 'sameCurrency', path: ['originalCurrency'] });
			}
			if (expense.originalAmount !== undefined) {
				const parsed = parseAmount(
					expense.originalAmount,
					getCurrency(expense.originalCurrency),
					formatLocale
				);
				const message = parsed.ok ? checkAmount(parsed.amount) : parsed.message;
				if (message) ctx.addIssue({ code: 'custom', message, path: ['originalAmount'] });
			}
		})
		.transform((expense) => {
			const originalAmount =
				expense.originalAmount === undefined
					? undefined
					: (
							parseAmount(
								expense.originalAmount,
								getCurrency(expense.originalCurrency),
								formatLocale
							) as { amount: number }
						).amount;
			return {
				...expense,
				recurrenceEndDate: expense.recurrenceRule === 'NONE' ? '' : expense.recurrenceEndDate,
				originalAmount,
				originalCurrency: expense.originalCurrency || '',
				paidFor: expense.paidFor.map(({ participant, shares }) => {
					const result = normalizeShare(expense.splitMode, shares, { currency, formatLocale });
					return { participant, shares: result.ok ? result.shares : 0 };
				})
			};
		});
}

type ExpenseSchema = ReturnType<typeof expenseFormSchema>;
export type ExpenseFormValues = z.output<ExpenseSchema>;
/** Raw form input, before parsing and normalization. */
export type ExpenseFormInput = z.input<ExpenseSchema>;

/** Saved per user and group in `user_group_prefs.default_splitting`. */
export type SplittingOptions = {
	splitMode: SplitMode;
	paidFor: ExpenseFormValues['paidFor'] | null;
};
