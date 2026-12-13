import type { Currency } from './currency.js';

/**
 * The only place amounts become text. Amounts are integer minor units everywhere; conversion to
 * decimal happens on strings so no float rounding is involved.
 */

export type MoneyDisplay = 'symbol' | 'code';
export type MoneyFormatOptions = {
	formatLocale?: string;
	display?: MoneyDisplay;
	/** Also show '+' on positive amounts, for balances where colour must not be the only signal. */
	signed?: boolean;
	/** Whole currency units, rounded half away from zero on the exact decimal; for chart labels. */
	rounded?: boolean;
};

/** Formats custom currencies; its symbol is swapped for the group's symbol after formatting. */
const REFERENCE_CURRENCY = 'EUR';

function assertMinor(amount: number) {
	if (!Number.isSafeInteger(amount)) {
		throw new RangeError(`Amount must be a safe integer of minor units, got ${amount}`);
	}
}

/** Exact decimal string of a minor-unit amount, e.g. (-5, 2) -> "-0.05". */
export function minorToDecimalString(amount: number, decimalDigits: number): string {
	assertMinor(amount);
	const digits = String(Math.abs(amount)).padStart(decimalDigits + 1, '0');
	const int = digits.slice(0, digits.length - decimalDigits);
	const frac = digits.slice(digits.length - decimalDigits);
	const sign = amount < 0 ? '-' : '';
	return decimalDigits > 0 ? `${sign}${int}.${frac}` : `${sign}${int}`;
}

/**
 * Converts a plain decimal string ("-12.345") to minor units, rounding half away from zero when it
 * has more fraction digits than the currency. Returns null for malformed input or unsafe results.
 */
function decimalStringToMinor(text: string, decimalDigits: number): number | null {
	const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text);
	if (!match || (match[2] === '' && !match[3])) return null;
	const [, sign, int = '', frac = ''] = match;
	const kept = frac.slice(0, decimalDigits).padEnd(decimalDigits, '0');
	let minor = Number((int || '0') + kept);
	if (frac.length > decimalDigits && Number(frac[decimalDigits]) >= 5) minor += 1;
	if (!Number.isSafeInteger(minor)) return null;
	return sign === '-' && minor !== 0 ? -minor : minor;
}

function numberToDecimalString(amount: number): string {
	const text = String(amount);
	if (!/e/i.test(text)) return text;
	// Exponent notation only occurs below 1e-6 or at 1e21+, which is far outside money range.
	return Math.abs(amount) < 1 ? amount.toFixed(20) : text;
}

/**
 * Major units as a number, e.g. 150 cents -> 1.5. For calculations at the edges only; never
 * format this number for display.
 */
export function amountAsDecimal(amount: number, currency: Currency, round = false): number {
	if (Number.isInteger(amount))
		return Number(minorToDecimalString(amount, currency.decimal_digits));
	if (round) return Number(minorToDecimalString(Math.round(amount), currency.decimal_digits));
	return amount / 10 ** currency.decimal_digits;
}

/**
 * Major units to minor units, e.g. 1.5 EUR -> 150. Works on the number's shortest decimal
 * representation, so 1.005 USD is 101 (not 100 as `Math.round(1.005 * 100)` gives).
 */
export function amountAsMinorUnits(amount: number, currency: Currency): number {
	if (!Number.isFinite(amount)) throw new RangeError(`Amount must be finite, got ${amount}`);
	const minor = decimalStringToMinor(numberToDecimalString(amount), currency.decimal_digits);
	if (minor === null) throw new RangeError(`Amount out of range: ${amount}`);
	return minor;
}

/** Minor units as a plain decimal string with the currency's digits, e.g. 150 EUR -> "1.50". */
export function formatAmountAsDecimal(amount: number, currency: Currency): string {
	return minorToDecimalString(amount, currency.decimal_digits);
}

function numberFormat(
	currency: Currency,
	{ formatLocale, display, signed, rounded }: MoneyFormatOptions
) {
	const custom = currency.code === '';
	const fractionDigits = rounded ? 0 : currency.decimal_digits;
	return new Intl.NumberFormat(formatLocale, {
		style: 'currency',
		currency: custom ? REFERENCE_CURRENCY : currency.code,
		currencyDisplay: !custom && display === 'code' ? 'code' : 'symbol',
		minimumFractionDigits: fractionDigits,
		maximumFractionDigits: fractionDigits,
		signDisplay: signed ? 'exceptZero' : rounded ? 'negative' : 'auto'
	});
}

/** `Intl` parts for an amount, with a custom currency's symbol in the `currency` part. */
export function formatMoneyParts(
	amount: number,
	currency: Currency,
	options: MoneyFormatOptions = {}
): Intl.NumberFormatPart[] {
	const decimal = minorToDecimalString(amount, currency.decimal_digits);
	// Intl accepts decimal strings and formats them exactly.
	const parts = numberFormat(currency, options).formatToParts(decimal as unknown as number);
	if (currency.code !== '') return parts;
	return parts.map((part) =>
		part.type === 'currency' ? { type: 'currency', value: currency.symbol } : part
	);
}

/**
 * Formats minor units for display. Symbol position, spacing, grouping and decimal separator come
 * from `formatLocale` (the user's regional format, not the UI language).
 */
export function formatMoney(
	amount: number,
	currency: Currency,
	options: MoneyFormatOptions = {}
): string {
	return formatMoneyParts(amount, currency, options)
		.map((part) => part.value)
		.join('');
}

/** An amount in `locale`, to tell whether two locales write numbers and currencies alike. */
export function localePatternSample(locale: string): string {
	return new Intl.NumberFormat(locale, { style: 'currency', currency: REFERENCE_CURRENCY }).format(
		-1234567.5
	);
}

export const numberingSystemOf = (locale: string): string | undefined =>
	new Intl.NumberFormat(locale).resolvedOptions().numberingSystem;

export type CurrencyAdornment = {
	position: 'prefix' | 'suffix';
	/** The symbol or code to show next to an amount input. */
	text: string;
	/** The locale's spacing between symbol and number ('' when they touch). */
	spacer: string;
};

/** Where and how a currency sits next to an amount, for input field adornments. */
export function getCurrencyAdornment(
	currency: Currency,
	options: MoneyFormatOptions = {}
): CurrencyAdornment {
	const parts = formatMoneyParts(10 ** currency.decimal_digits, currency, options);
	const currencyIndex = parts.findIndex((p) => p.type === 'currency');
	const integerIndex = parts.findIndex((p) => p.type === 'integer');
	const position = currencyIndex < integerIndex ? 'prefix' : 'suffix';
	const lastNumberIndex = parts.findLastIndex((p) => p.type === 'integer' || p.type === 'fraction');
	const between =
		position === 'prefix'
			? parts.slice(currencyIndex + 1, integerIndex)
			: parts.slice(lastNumberIndex + 1, currencyIndex);
	return {
		position,
		text: parts[currencyIndex]?.value ?? currency.symbol,
		spacer: between
			.filter((p) => p.type === 'literal')
			.map((p) => p.value)
			.join('')
	};
}

/**
 * A scaled integer (`1250` with 2 digits) as text for an input field: the locale's decimal
 * separator, no grouping or symbol, so `parseDecimalInput` reads it back. `trim` drops trailing
 * zeros ("1.5" rather than "1.50"), for share counts and percentages.
 */
export function formatDecimalInput(
	scaled: number,
	decimalDigits: number,
	options: { formatLocale?: string; trim?: boolean } = {}
): string {
	let text = minorToDecimalString(scaled, decimalDigits);
	if (options.trim && text.includes('.')) text = text.replace(/\.?0+$/, '');
	return text.replace('.', separators(options.formatLocale).decimal);
}

export type ParseMoneyError = 'empty' | 'invalid' | 'too-precise' | 'too-large';
export type ParseMoneyResult = { ok: true; amount: number } | { ok: false; error: ParseMoneyError };

const MINUS = /^[-−]|[-−]$/;
const SPACES = /[\s   ]/g;
const APOSTROPHES = /['’]/g;

function separators(formatLocale: string | undefined) {
	const parts = new Intl.NumberFormat(formatLocale).formatToParts(1234567.5);
	return {
		decimal: parts.find((p) => p.type === 'decimal')?.value ?? '.',
		group: parts.find((p) => p.type === 'group')?.value ?? ','
	};
}

/**
 * Parses user input into minor units. Accepts `,` or `.` as the decimal separator, the locale's
 * grouping (including no-break and narrow no-break spaces and apostrophes), a leading or trailing
 * minus (ASCII or U+2212) or plus, and the currency's symbol or code. A single `,`/`.` followed
 * by exactly three digits is grouping when the locale groups with it, otherwise a decimal point.
 * More fraction digits than the currency has is an error, not a rounding. Arithmetic
 * (`12.50+3*2`) is evaluated instead, see `evaluateMoneyExpression`.
 */
export function parseMoneyInput(
	text: string,
	currency: Currency,
	options: MoneyFormatOptions = {}
): ParseMoneyResult {
	const strip = currencyTexts(currency, options);
	const expression = expressionText(text, strip);
	if (expression !== null) {
		return evaluateMoneyExpression(expression, currency.decimal_digits, options.formatLocale);
	}
	return parseDecimalInput(text, currency.decimal_digits, {
		formatLocale: options.formatLocale,
		strip
	});
}

/**
 * Whether `text` is arithmetic (`12.50+3*2`) rather than a single amount, so the field can show
 * the result while it is typed.
 */
export function isMoneyExpression(
	text: string,
	currency: Currency,
	options: MoneyFormatOptions = {}
): boolean {
	return expressionText(text, currencyTexts(currency, options)) !== null;
}

function currencyTexts(currency: Currency, options: MoneyFormatOptions): string[] {
	return [
		currency.code,
		currency.symbol,
		currency.symbol_native,
		getCurrencyAdornment(currency, options).text
	];
}

function stripTexts(text: string, strip: string[]): string {
	let s = text;
	for (const t of strip.filter((t) => t !== '').sort((a, b) => b.length - a.length)) {
		s = s.split(t).join('');
	}
	return s.replace(SPACES, '').replace(APOSTROPHES, '');
}

const OPERATORS = /[+\-−*/×÷()]/;
/** Longer input is not arithmetic anyone types into an amount field, and bounds the BigInt sizes. */
const MAX_EXPRESSION_LENGTH = 100;

/**
 * The input without currency texts and spaces when it holds an operator besides the sign of a
 * single amount (a leading `+`/`-`, a trailing `-`), otherwise null.
 */
function expressionText(text: string, strip: string[]): string | null {
	const s = stripTexts(text, strip);
	const unsigned = s.replace(/^[+\-−]/, '').replace(/[-−]$/, '');
	return OPERATORS.test(unsigned) ? s : null;
}

/** Operands are read to this many decimals: `1.5*3` is fine in a currency without decimals. */
const OPERAND_DIGITS = 8;

type Fraction = { n: bigint; d: bigint };

function gcd(a: bigint, b: bigint): bigint {
	let [x, y] = [a < 0n ? -a : a, b < 0n ? -b : b];
	while (y !== 0n) [x, y] = [y, x % y];
	return x;
}

function fraction(n: bigint, d: bigint): Fraction {
	const sign = d < 0n ? -1n : 1n;
	const g = gcd(n, d) || 1n;
	return { n: (sign * n) / g, d: (sign * d) / g };
}

class ExpressionError extends Error {
	constructor(readonly code: ParseMoneyError) {
		super(code);
	}
}

/**
 * Evaluates `+ - * /` with the usual precedence, parentheses and one sign per operand, on exact
 * fractions. Each operand follows `parseDecimalInput`'s locale rules; the result is rounded once,
 * half away from zero, to the currency's minor units (division needs it, `10/3`).
 */
function evaluateMoneyExpression(
	text: string,
	decimalDigits: number,
	formatLocale: string | undefined
): ParseMoneyResult {
	if (text.length > MAX_EXPRESSION_LENGTH) return { ok: false, error: 'invalid' };
	const tokens = text.match(/[\d.,]+|[+\-−*/×÷()]|./g) ?? [];
	let at = 0;

	const peek = () => tokens[at];
	const fail = (code: ParseMoneyError = 'invalid'): never => {
		throw new ExpressionError(code);
	};

	function sum(): Fraction {
		let value = product();
		while (peek() === '+' || peek() === '-' || peek() === '−') {
			const minus = tokens[at++] !== '+';
			const right = product();
			value = fraction(
				value.n * right.d + (minus ? -right.n : right.n) * value.d,
				value.d * right.d
			);
		}
		return value;
	}

	function product(): Fraction {
		let value = operand();
		while (peek() === '*' || peek() === '×' || peek() === '/' || peek() === '÷') {
			const divide = tokens[at] === '/' || tokens[at] === '÷';
			at++;
			const right = operand();
			if (divide && right.n === 0n) fail();
			value = divide
				? fraction(value.n * right.d, value.d * right.n)
				: fraction(value.n * right.n, value.d * right.d);
		}
		return value;
	}

	function operand(): Fraction {
		let negative = false;
		if (peek() === '+' || peek() === '-' || peek() === '−') negative = tokens[at++] !== '+';
		const token = tokens[at++];
		let value: Fraction;
		if (token === '(') {
			value = sum();
			if (tokens[at++] !== ')') fail();
		} else if (token !== undefined && /^[\d.,]+$/.test(token)) {
			const parsed = parseDecimalInput(token, OPERAND_DIGITS, { formatLocale });
			if (!parsed.ok) fail(parsed.error === 'too-large' ? 'too-large' : 'invalid');
			value = fraction(BigInt(parsed.ok ? parsed.amount : 0), 10n ** BigInt(OPERAND_DIGITS));
		} else {
			return fail();
		}
		return negative ? { n: -value.n, d: value.d } : value;
	}

	try {
		const value = sum();
		if (at !== tokens.length) return { ok: false, error: 'invalid' };
		const scaled = value.n * 10n ** BigInt(decimalDigits);
		const magnitude = scaled < 0n ? -scaled : scaled;
		let minor = magnitude / value.d;
		if ((magnitude % value.d) * 2n >= value.d) minor += 1n;
		if (minor > BigInt(Number.MAX_SAFE_INTEGER)) return { ok: false, error: 'too-large' };
		const amount = Number(minor);
		return { ok: true, amount: scaled < 0n && amount !== 0 ? -amount : amount };
	} catch (err) {
		if (err instanceof ExpressionError) return { ok: false, error: err.code };
		throw err;
	}
}

/**
 * Parses a locale-formatted decimal (same rules as `parseMoneyInput`) into an integer scaled by
 * `10^decimalDigits`. With `round`, extra fraction digits round half away from zero instead of
 * being an error; used for share counts and percentages.
 */
export function parseDecimalInput(
	text: string,
	decimalDigits: number,
	options: { formatLocale?: string; round?: boolean; strip?: string[] } = {}
): ParseMoneyResult {
	let s = text.trim();
	if (s === '') return { ok: false, error: 'empty' };

	s = stripTexts(s, options.strip ?? []);

	let negative = false;
	if (MINUS.test(s)) {
		negative = true;
		s = s.replace(MINUS, '');
	} else if (s.startsWith('+')) {
		s = s.slice(1);
	}
	if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return { ok: false, error: 'invalid' };

	const { decimal: localeDecimal, group: localeGroup } = separators(options.formatLocale);
	const lastDot = s.lastIndexOf('.');
	const lastComma = s.lastIndexOf(',');
	let decimalSep: string | null = null;
	if (lastDot >= 0 && lastComma >= 0) {
		decimalSep = lastDot > lastComma ? '.' : ',';
	} else if (lastDot >= 0 || lastComma >= 0) {
		const sep = lastDot >= 0 ? '.' : ',';
		const count = s.split(sep).length - 1;
		const digitsAfter = s.length - s.lastIndexOf(sep) - 1;
		const localeGroupsWithIt = sep === localeGroup && sep !== localeDecimal;
		const grouping = count > 1 || (digitsAfter === 3 && localeGroupsWithIt);
		decimalSep = grouping ? null : sep;
	}

	let intPart = s;
	let fracPart = '';
	if (decimalSep) {
		const at = s.lastIndexOf(decimalSep);
		intPart = s.slice(0, at);
		fracPart = s.slice(at + 1);
		if (/[.,]/.test(fracPart)) return { ok: false, error: 'invalid' };
	}
	const groups = intPart.split(/[.,]/);
	if (groups.length > 1 && groups.some((g, i) => g === '' || (i > 0 && g.length < 2))) {
		return { ok: false, error: 'invalid' };
	}
	intPart = groups.join('');
	if (intPart === '' && fracPart === '') return { ok: false, error: 'invalid' };
	if (fracPart.length > decimalDigits && !options.round) return { ok: false, error: 'too-precise' };

	const minor = decimalStringToMinor(`${intPart}.${fracPart}`, decimalDigits);
	if (minor === null) return { ok: false, error: 'too-large' };
	return { ok: true, amount: negative && minor !== 0 ? -minor : minor };
}

/** Rates are kept to this many decimals, which covers a currency that is worth 1e-8 of another. */
const RATE_DIGITS = 8;

export type ParseRateResult = { ok: true; rate: number } | { ok: false; error: ParseMoneyError };

/** A typed exchange rate (an amount of the group currency per unit of the other one). */
export function parseRateInput(text: string, formatLocale?: string): ParseRateResult {
	const result = parseDecimalInput(text, RATE_DIGITS, { formatLocale, round: true });
	return result.ok ? { ok: true, rate: result.amount / 10 ** RATE_DIGITS } : result;
}

/** A rate as the text of its field, in the locale's decimal separator and without grouping. */
export function formatRateInput(rate: number, formatLocale?: string): string {
	return formatDecimalInput(Math.round(rate * 10 ** RATE_DIGITS), RATE_DIGITS, {
		formatLocale,
		trim: true
	});
}

/**
 * A rate for reading, as an amount of `currency` with up to six significant digits (0.0912, not
 * 0.09): the currency sits where the locale writes it.
 */
export function formatRate(
	rate: number,
	currency: Currency,
	{ formatLocale, display }: Pick<MoneyFormatOptions, 'formatLocale' | 'display'> = {}
): string {
	return new Intl.NumberFormat(formatLocale, {
		style: 'currency',
		currency: currency.code || REFERENCE_CURRENCY,
		currencyDisplay: currency.code !== '' && display === 'code' ? 'code' : 'symbol',
		maximumSignificantDigits: 6
	})
		.formatToParts(rate)
		.map((part) =>
			currency.code === '' && part.type === 'currency' ? currency.symbol : part.value
		)
		.join('');
}
