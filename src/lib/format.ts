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
