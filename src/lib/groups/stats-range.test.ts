import { describe, expect, it } from 'vitest';
import {
	DEFAULT_STATS_RANGE,
	parseStatsRange,
	resolveStatsRange,
	sameStatsRange,
	statsRangeParams
} from './stats-range.js';

const parse = (query: string) => parseStatsRange(new URLSearchParams(query));

describe('resolveStatsRange', () => {
	it('leaves all time open', () => {
		expect(resolveStatsRange({ preset: 'all' }, '2026-02-14')).toEqual({});
	});

	it('covers the whole current month, including a leap February', () => {
		expect(resolveStatsRange({ preset: 'month' }, '2026-02-14')).toEqual({
			from: '2026-02-01',
			to: '2026-02-28'
		});
		expect(resolveStatsRange({ preset: 'month' }, '2028-02-14')).toEqual({
			from: '2028-02-01',
			to: '2028-02-29'
		});
		expect(resolveStatsRange({ preset: 'month' }, '2026-12-31')).toEqual({
			from: '2026-12-01',
			to: '2026-12-31'
		});
	});

	it('covers the last 30 days including today', () => {
		expect(resolveStatsRange({ preset: 'last30' }, '2026-03-30')).toEqual({
			from: '2026-03-01',
			to: '2026-03-30'
		});
		expect(resolveStatsRange({ preset: 'last30' }, '2026-01-10')).toEqual({
			from: '2025-12-12',
			to: '2026-01-10'
		});
	});

	it('covers the current calendar year', () => {
		expect(resolveStatsRange({ preset: 'year' }, '2026-06-01')).toEqual({
			from: '2026-01-01',
			to: '2026-12-31'
		});
	});

	it('passes a custom range through', () => {
		expect(
			resolveStatsRange({ preset: 'custom', from: '2026-01-05', to: '2026-01-09' }, '2026-06-01')
		).toEqual({ from: '2026-01-05', to: '2026-01-09' });
	});
});

describe('parseStatsRange', () => {
	it('defaults to this year', () => {
		expect(DEFAULT_STATS_RANGE).toEqual({ preset: 'year' });
		expect(parse('')).toEqual(DEFAULT_STATS_RANGE);
		expect(parse('range=nonsense')).toEqual(DEFAULT_STATS_RANGE);
	});

	it('reads the presets', () => {
		expect(parse('range=month')).toEqual({ preset: 'month' });
		expect(parse('range=last30')).toEqual({ preset: 'last30' });
		expect(parse('range=year')).toEqual({ preset: 'year' });
		expect(parse('range=all')).toEqual({ preset: 'all' });
	});

	it('reads a custom range and swaps reversed dates', () => {
		expect(parse('range=custom&from=2026-01-01&to=2026-02-01')).toEqual({
			preset: 'custom',
			from: '2026-01-01',
			to: '2026-02-01'
		});
		expect(parse('range=custom&from=2026-02-01&to=2026-01-01')).toEqual({
			preset: 'custom',
			from: '2026-01-01',
			to: '2026-02-01'
		});
	});

	it('falls back to the default for a custom range that is incomplete or not a date', () => {
		expect(parse('range=custom')).toEqual(DEFAULT_STATS_RANGE);
		expect(parse('range=custom&from=2026-01-01')).toEqual(DEFAULT_STATS_RANGE);
		expect(parse('range=custom&from=2026-02-30&to=2026-03-01')).toEqual(DEFAULT_STATS_RANGE);
		expect(parse('range=custom&from=yesterday&to=today')).toEqual(DEFAULT_STATS_RANGE);
	});
});

describe('statsRangeParams', () => {
	it('round-trips every kind of range', () => {
		for (const range of [
			{ preset: 'all' as const },
			{ preset: 'month' as const },
			{ preset: 'last30' as const },
			{ preset: 'year' as const },
			{ preset: 'custom' as const, from: '2026-01-01', to: '2026-01-31' }
		]) {
			expect(parseStatsRange(statsRangeParams(range))).toEqual(range);
		}
	});

	it('writes nothing for the default and range=all for all time', () => {
		expect(statsRangeParams(DEFAULT_STATS_RANGE).toString()).toBe('');
		expect(statsRangeParams({ preset: 'all' }).toString()).toBe('range=all');
	});
});

describe('sameStatsRange', () => {
	it('compares by what the URL would say', () => {
		expect(sameStatsRange({ preset: 'month' }, { preset: 'month' })).toBe(true);
		expect(sameStatsRange({ preset: 'month' }, { preset: 'year' })).toBe(false);
	});
});
