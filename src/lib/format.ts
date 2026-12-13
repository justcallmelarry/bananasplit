export type DateTimeStyle = NonNullable<Intl.DateTimeFormatOptions['dateStyle']>;
type DateFormatOptions = { dateStyle?: DateTimeStyle; timeStyle?: DateTimeStyle };

export function formatDate(date: Date, locale: string, options: DateFormatOptions = {}) {
	return date.toLocaleString(locale, options);
}

/**
 * A date-only value on its own calendar day at local midnight. Accepts `YYYY-MM-DD` (how
 * bananasplit stores dates) or a Date at UTC midnight (a DATE column value): reading either in
 * the local timezone would shift it to the previous day west of UTC.
 */
export function dateOnlyToLocalDate(date: Date | string): Date {
	if (typeof date === 'string') {
		const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
		if (!match) throw new RangeError(`Not a YYYY-MM-DD date: ${date}`);
		return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
	}
	return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** Today's date in the local timezone as `YYYY-MM-DD`. */
export function todayDateOnly(now = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Formats a date-only value (see `dateOnlyToLocalDate`) for display. */
export function formatDateOnly(
	date: Date | string,
	locale: string,
	options: DateFormatOptions = {}
) {
	return dateOnlyToLocalDate(date).toLocaleString(locale, options);
}

/** Day, month and year in digits, which shows a locale's order and separators (12.03.2026). */
export function formatDateNumeric(date: Date | string, locale: string) {
	return dateOnlyToLocalDate(date).toLocaleDateString(locale, {
		day: 'numeric',
		month: 'numeric',
		year: 'numeric'
	});
}

export const DATE_SHORTS = ['', 'iso', 'dmy', 'mdy', 'dmy-dot'] as const;
export const DATE_LONGS = ['', 'iso', 'dmy', 'mdy'] as const;

/** `''` follows the regional format. */
export type DateShort = (typeof DATE_SHORTS)[number];
export type DateLong = (typeof DATE_LONGS)[number];

export type DateFormat = {
	formatLocale: string | undefined;
	dateShort: DateShort;
	dateLong: DateLong;
};

export type DateOrder = 'dmy' | 'mdy' | 'ymd';

const pad = (n: number) => String(n).padStart(2, '0');

function parts(date: Date | string) {
	const local = dateOnlyToLocalDate(date);
	return { year: local.getFullYear(), month: local.getMonth() + 1, day: local.getDate(), local };
}

const isoOf = (date: Date | string) => {
	const { year, month, day } = parts(date);
	return `${year}-${pad(month)}-${pad(day)}`;
};

/** Digits only: 2026-12-13, 13/12/2026, 12/13/2026, 13.12.2026, or the regional format's own. */
export function formatShortDate(date: Date | string, format: DateFormat): string {
	const { year, month, day } = parts(date);
	switch (format.dateShort) {
		case 'iso':
			return isoOf(date);
		case 'dmy':
			return `${pad(day)}/${pad(month)}/${year}`;
		case 'mdy':
			return `${pad(month)}/${pad(day)}/${year}`;
		case 'dmy-dot':
			return `${pad(day)}.${pad(month)}.${year}`;
		default:
			return formatDateNumeric(date, format.formatLocale ?? 'en');
	}
}

/** With the month as a word: 13 Dec 2026, Dec 13, 2026, 2026-12-13, or the regional format's own. */
export function formatLongDate(date: Date | string, format: DateFormat): string {
	const locale = format.formatLocale ?? 'en';
	const { year, day, local } = parts(date);
	const month = () => local.toLocaleString(locale, { month: 'short' });
	switch (format.dateLong) {
		case 'iso':
			return isoOf(date);
		case 'dmy':
			return `${day} ${month()} ${year}`;
		case 'mdy':
			return `${month()} ${day}, ${year}`;
		default:
			return local.toLocaleString(locale, { dateStyle: 'medium' });
	}
}

/** A moment as a long date and the time of day, in the local timezone. */
export function formatLongDateTime(moment: Date, format: DateFormat): string {
	const locale = format.formatLocale ?? 'en';
	if (format.dateLong === '') {
		return moment.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
	}
	const time = moment.toLocaleTimeString(locale, { timeStyle: 'short' });
	return `${formatLongDate(todayDateOnly(moment), format)} ${time}`;
}

/** The order the short format writes day, month and year in. */
export function shortDateOrder(format: DateFormat): DateOrder {
	switch (format.dateShort) {
		case 'iso':
			return 'ymd';
		case 'mdy':
			return 'mdy';
		case 'dmy':
		case 'dmy-dot':
			return 'dmy';
		default: {
			const order = new Intl.DateTimeFormat(format.formatLocale ?? 'en', {
				day: 'numeric',
				month: 'numeric',
				year: 'numeric'
			})
				.formatToParts(new Date(2026, 11, 13))
				.flatMap((part) =>
					part.type === 'day'
						? ['d']
						: part.type === 'month'
							? ['m']
							: part.type === 'year'
								? ['y']
								: []
				)
				.join('');
			return order === 'ymd' || order === 'mdy' ? order : 'dmy';
		}
	}
}

/**
 * Reads typed text as a date in the short format's order into `YYYY-MM-DD`; null when it is not a
 * real date. Any separator works, and a year first is always read as year-month-day, so ISO dates
 * can be typed whatever the format is.
 */
export function parseShortDate(text: string, format: DateFormat): string | null {
	const groups = text.trim().match(/^(\d{1,4})\D+(\d{1,2})\D+(\d{1,4})$/);
	if (!groups) return null;
	const [first, second, third] = [groups[1], groups[2], groups[3]];
	let year: string, month: string, day: string;
	if (first.length === 4) [year, month, day] = [first, second, third];
	else if (third.length === 4) {
		const order = shortDateOrder(format);
		[month, day] = order === 'mdy' ? [first, second] : [second, first];
		year = third;
	} else return null;
	if (month.length > 2 || day.length > 2) return null;
	const [y, mo, d] = [Number(year), Number(month), Number(day)];
	const check = new Date(y, mo - 1, d);
	if (check.getFullYear() !== y || check.getMonth() !== mo - 1 || check.getDate() !== d)
		return null;
	return `${year}-${pad(mo)}-${pad(d)}`;
}

export function formatFileSize(size: number, locale: string) {
	const formatNumber = (num: number) =>
		num.toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: 1 });

	if (size > 1024 ** 3) return `${formatNumber(size / 1024 ** 3)} GB`;
	if (size > 1024 ** 2) return `${formatNumber(size / 1024 ** 2)} MB`;
	if (size > 1024) return `${formatNumber(size / 1024)} kB`;
	return `${formatNumber(size)} B`;
}

/** Lower-cases and strips diacritics for search, e.g. "ÁäÅ" -> "aaa". */
export function normalizeString(input: string): string {
	return input.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** "just now", "5 minutes ago", "yesterday": when something last happened, to the coarsest sensible unit. */
export function formatAgo(then: number, now: number, locale: string): string {
	const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
	const elapsed = Math.max(0, now - then);
	if (elapsed < MINUTE_MS) return rtf.format(0, 'second');
	if (elapsed < HOUR_MS) return rtf.format(-Math.floor(elapsed / MINUTE_MS), 'minute');
	if (elapsed < DAY_MS) return rtf.format(-Math.floor(elapsed / HOUR_MS), 'hour');
	return rtf.format(-Math.floor(elapsed / DAY_MS), 'day');
}

/** A fraction as a whole percentage in the locale (0.256 is 26%). */
export function formatPercent(ratio: number, locale: string | undefined): string {
	return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(
		ratio
	);
}
