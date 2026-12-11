import { getCurrency } from '../currency.js';
import { EVEN_SHARE, SHARE_SCALE_DIGITS } from '../rules.js';
import { SPLIT_MODES, type SplitMode } from '../types.js';

/**
 * The friendly forms of an expense payload for scripts (bananasplit#65), turned into the raw
 * encoding `validateExpenseInput` reads: participants by id or name, categories by id or key,
 * decimal amount strings, and a readable `split`. Pure and free of `Intl` so the PocketBase hooks
 * can run it. The raw fields stay accepted.
 */

export type FriendlyError = { code: string; message: string };
export type FriendlyErrors = Record<string, FriendlyError>;

export type FriendlyDirectory = {
	participants: readonly { id: string; name: string }[];
	categories: readonly { id: string; key: string }[];
	/** ISO code of the group's currency, or '' for a custom one. */
	currencyCode: string;
};

type Body = Record<string, unknown>;

const isObject = (value: unknown): value is Body =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const absent = (value: unknown) => value === undefined || value === null;

export type StrictDecimal =
	{ ok: true; units: number } | { ok: false; error: 'invalid' | 'tooManyDecimals' | 'tooLarge' };

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * `"12.30"` as 1230 with 2 digits. Strict: a dot as the only separator, no thousands separators,
 * spaces, signs other than a leading minus, exponents or more decimals than `digits`. It never
 * rounds.
 */
export function parseStrictDecimal(text: string, digits: number): StrictDecimal {
	const match = DECIMAL.exec(text);
	if (!match) return { ok: false, error: 'invalid' };
	const [, sign, whole, fraction = ''] = match;
	if (fraction.length > digits) return { ok: false, error: 'tooManyDecimals' };
	const units = Number(whole + fraction.padEnd(digits, '0'));
	if (!Number.isSafeInteger(units)) return { ok: false, error: 'tooLarge' };
	return { ok: true, units: sign ? -units : units };
}

function digitsOf(code: string): number {
	return getCurrency(code).decimal_digits;
}

function list(values: readonly string[]): string {
	return values.length ? values.join(', ') : '(none)';
}

class Resolver {
	readonly errors: FriendlyErrors = {};

	constructor(readonly directory: FriendlyDirectory) {}

	fail(path: string, code: string, message: string) {
		this.errors[path] ??= { code, message };
	}

	/** A participant's id from an id or an exact name; undefined (and an error) when unknown. */
	participant(path: string, value: unknown): string | undefined {
		let reference = value;
		if (isObject(value)) {
			if (typeof value.id === 'string' && absent(value.name)) reference = value.id;
			else if (typeof value.name === 'string' && absent(value.id)) reference = value.name;
			else {
				this.fail(path, 'invalid', 'Give a participant as an id or a name, or {"id"} or {"name"}.');
				return undefined;
			}
		}
		// What is not text is left for the validator to report as it always has.
		if (typeof reference !== 'string' || reference === '') return undefined;
		const { participants } = this.directory;
		const byId = participants.find((p) => p.id === reference);
		if (byId) return byId.id;
		const byName = participants.filter((p) => p.name === reference);
		if (byName.length === 1) return byName[0].id;
		this.fail(
			path,
			byName.length > 1 ? 'ambiguous' : 'invalid',
			byName.length > 1
				? `Several participants are called "${reference}"; use an id.`
				: `Unknown participant "${reference}". Valid: ${list(participants.map((p) => p.name))}.`
		);
		return undefined;
	}

	category(value: unknown): string | undefined {
		if (typeof value !== 'string' || value === '') return undefined;
		const { categories } = this.directory;
		const found = categories.find((c) => c.id === value) ?? categories.find((c) => c.key === value);
		if (found) return found.id;
		this.fail(
			'category',
			'invalid',
			`Unknown category "${value}". Use an id or a key such as ${categories
				.slice(0, 3)
				.map((c) => c.key)
				.join(', ')}.`
		);
		return undefined;
	}

	decimal(
		path: string,
		value: unknown,
		digits: number,
		code: string,
		label: string
	): number | undefined {
		if (typeof value !== 'string') {
			this.fail(path, 'invalid', `${label} must be a string such as "12.30", not a number.`);
			return undefined;
		}
		const parsed = parseStrictDecimal(value, digits);
		if (parsed.ok) return parsed.units;
		this.fail(
			path,
			parsed.error === 'tooManyDecimals' ? 'tooManyDecimals' : 'invalid',
			parsed.error === 'tooManyDecimals'
				? `${label} has more than ${digits} decimals${code ? ` for ${code}` : ''}.`
				: `${label} "${value}" is not a plain decimal like "12.30": no thousands separators, spaces or exponents.`
		);
		return undefined;
	}
}

const SPLIT_KEYS: Record<SplitMode, string | null> = {
	EVENLY: null,
	BY_SHARES: 'shares',
	BY_PERCENTAGE: 'percentages',
	BY_AMOUNT: 'amounts'
};

function resolveSplit(r: Resolver, split: unknown, out: Body, groupDigits: number) {
	if (!isObject(split)) return r.fail('split', 'invalid', 'split must be an object with a mode.');
	const mode = split.mode;
	if (typeof mode !== 'string' || !(SPLIT_MODES as readonly string[]).includes(mode)) {
		return r.fail('split.mode', 'invalid', `mode must be one of ${SPLIT_MODES.join(', ')}.`);
	}
	const splitMode = mode as SplitMode;
	const own = splitMode === 'EVENLY' ? 'participants' : SPLIT_KEYS[splitMode]!;
	for (const key of Object.keys(split)) {
		if (key !== 'mode' && key !== own) {
			r.fail(
				`split.${key}`,
				'invalid',
				`${key} does not belong to a ${splitMode} split; use ${own}.`
			);
		}
	}

	const rows: { participant: string; shares: number }[] = [];
	const seen = new Set<string>();
	const add = (path: string, reference: unknown, weight: number | undefined) => {
		const id = r.participant(path, reference);
		if (id === undefined || weight === undefined) return;
		if (seen.has(id)) return r.fail(path, 'duplicate', 'This participant is listed twice.');
		seen.add(id);
		rows.push({ participant: id, shares: weight });
	};

	if (splitMode === 'EVENLY') {
		const names = split.participants;
		if (!Array.isArray(names) || names.length === 0) {
			return r.fail('split.participants', 'invalid', 'participants must be a non-empty list.');
		}
		names.forEach((name, i) => add(`split.participants.${i}`, name, EVEN_SHARE));
	} else {
		const map = split[own];
		if (!isObject(map) || Object.keys(map).length === 0) {
			return r.fail(`split.${own}`, 'invalid', `${own} must map participants to values.`);
		}
		for (const [name, value] of Object.entries(map)) {
			const path = `split.${own}.${name}`;
			let weight: number | undefined;
			if (splitMode === 'BY_SHARES') {
				if (typeof value === 'number' && Number.isInteger(value)) weight = value * EVEN_SHARE;
				else if (typeof value === 'string') {
					weight = r.decimal(path, value, SHARE_SCALE_DIGITS, '', 'The share count');
				} else r.fail(path, 'invalid', 'A share count is a whole number or a decimal string.');
			} else if (splitMode === 'BY_PERCENTAGE') {
				weight = r.decimal(path, value, SHARE_SCALE_DIGITS, '', 'The percentage');
			} else {
				weight = r.decimal(path, value, groupDigits, r.directory.currencyCode, 'The amount');
				if (weight !== undefined && weight < 0) {
					r.fail(path, 'invalid', 'A split amount cannot be negative.');
					weight = undefined;
				}
			}
			add(path, name, weight);
		}
	}
	out.splitMode = splitMode;
	out.paidFor = rows;
}

/**
 * Resolves the friendly forms in `body` against the group's `directory`. Returns the raw-form
 * body (a copy), or the errors keyed by field path with a message that names the offending value.
 */
export function resolveFriendlyBody(
	body: Body,
	directory: FriendlyDirectory
): { body: Body; errors: null } | { body: null; errors: FriendlyErrors } {
	const r = new Resolver(directory);
	const out: Body = { ...body };
	const groupDigits = digitsOf(directory.currencyCode);

	if ('paidBy' in body && !absent(body.paidBy)) {
		const id = r.participant('paidBy', body.paidBy);
		if (id !== undefined) out.paidBy = id;
	}

	if ('category' in body && typeof body.category === 'string' && body.category !== '') {
		const id = r.category(body.category);
		if (id !== undefined) out.category = id;
	}

	if (!absent(body.amountDecimal)) {
		const units = r.decimal(
			'amountDecimal',
			body.amountDecimal,
			groupDigits,
			directory.currencyCode,
			'amountDecimal'
		);
		if (units !== undefined) {
			if (!absent(body.amount) && body.amount !== units) {
				r.fail(
					'amountDecimal',
					'mismatch',
					`amountDecimal is ${units} minor units but amount is ${String(body.amount)}.`
				);
			} else out.amount = units;
		}
	}
	delete out.amountDecimal;

	if (!absent(body.originalAmountDecimal)) {
		const code = typeof body.originalCurrency === 'string' ? body.originalCurrency : '';
		if (code === '') {
			r.fail(
				'originalAmountDecimal',
				'originalCurrencyRequired',
				'originalAmountDecimal needs originalCurrency.'
			);
		} else {
			const units = r.decimal(
				'originalAmountDecimal',
				body.originalAmountDecimal,
				digitsOf(code),
				code,
				'originalAmountDecimal'
			);
			if (units !== undefined) {
				if (!absent(body.originalAmount) && body.originalAmount !== units) {
					r.fail(
						'originalAmountDecimal',
						'mismatch',
						`originalAmountDecimal is ${units} minor units but originalAmount is ${String(body.originalAmount)}.`
					);
				} else out.originalAmount = units;
			}
		}
	}
	delete out.originalAmountDecimal;

	if (Array.isArray(body.paidFor)) {
		out.paidFor = body.paidFor.map((row, i) => {
			if (!isObject(row)) return row;
			const id = r.participant(`paidFor.${i}.participant`, row.participant);
			return id === undefined ? row : { ...row, participant: id };
		});
	}

	if (!absent(body.split)) {
		if (!absent(body.paidFor) || !absent(body.splitMode)) {
			r.fail('split', 'conflictsWithRaw', 'Use split or paidFor with splitMode, not both.');
		} else resolveSplit(r, body.split, out, groupDigits);
	}
	delete out.split;

	return Object.keys(r.errors).length
		? { body: null, errors: r.errors }
		: { body: out, errors: null };
}
