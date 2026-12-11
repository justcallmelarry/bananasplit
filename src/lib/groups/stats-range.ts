export const STATS_PRESETS = ['all', 'month', 'last30', 'year'] as const;

export type StatsPreset = (typeof STATS_PRESETS)[number];

export type StatsRange = { preset: StatsPreset } | { preset: 'custom'; from: string; to: string };

/** Inclusive `YYYY-MM-DD` bounds; a missing bound is open. */
export type DateBounds = { from?: string; to?: string };

export const ALL_TIME: StatsRange = { preset: 'all' };

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (n: number) => String(n).padStart(2, '0');

function isDateOnly(value: string | null): value is string {
	const match = value ? DATE.exec(value) : null;
	if (!match) return false;
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const date = new Date(Date.UTC(year, month - 1, day));
	return (
		date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
	);
}

function addDays(date: string, days: number): string {
	const [year, month, day] = date.split('-').map(Number);
	const moved = new Date(Date.UTC(year, month - 1, day + days));
	return `${moved.getUTCFullYear()}-${pad(moved.getUTCMonth() + 1)}-${pad(moved.getUTCDate())}`;
}

function endOfMonth(year: number, month: number): string {
	return `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;
}

/** The dates a range covers given today's date (`YYYY-MM-DD`); all time is unbounded. */
export function resolveStatsRange(range: StatsRange, today: string): DateBounds {
	const [year, month] = today.split('-').map(Number);
	switch (range.preset) {
		case 'all':
			return {};
		case 'month':
			return { from: `${year}-${pad(month)}-01`, to: endOfMonth(year, month) };
		case 'last30':
			return { from: addDays(today, -29), to: today };
		case 'year':
			return { from: `${year}-01-01`, to: `${year}-12-31` };
		case 'custom':
			return { from: range.from, to: range.to };
	}
}

/** Reads `?range=month|last30|year` or `?range=custom&from=…&to=…`; anything else is all time. */
export function parseStatsRange(params: Pick<URLSearchParams, 'get'>): StatsRange {
	const preset = params.get('range');
	if (preset === 'custom') {
		const from = params.get('from');
		const to = params.get('to');
		if (!isDateOnly(from) || !isDateOnly(to)) return ALL_TIME;
		return from <= to ? { preset, from, to } : { preset, from: to, to: from };
	}
	const known = STATS_PRESETS.find((candidate) => candidate === preset);
	return known ? { preset: known } : ALL_TIME;
}

/** The query that `parseStatsRange` reads back; all time has none. */
export function statsRangeParams(range: StatsRange): URLSearchParams {
	const params = new URLSearchParams();
	if (range.preset === 'all') return params;
	params.set('range', range.preset);
	if (range.preset === 'custom') {
		params.set('from', range.from);
		params.set('to', range.to);
	}
	return params;
}

export const sameStatsRange = (a: StatsRange, b: StatsRange) =>
	statsRangeParams(a).toString() === statsRangeParams(b).toString();
