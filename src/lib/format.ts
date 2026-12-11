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
