import { describe, expect, it } from 'vitest';
import { exportFilename } from './filename.js';

describe('exportFilename', () => {
	it('joins the group name, the date and the extension', () => {
		expect(exportFilename('Summer trip', '2026-12-12', 'csv')).toBe('Summer-trip-2026-12-12.csv');
	});

	it('keeps letters from any script and turns the rest into single dashes', () => {
		expect(exportFilename('Café ☕ / Åre: 2026?', '2026-12-12', 'json')).toBe(
			'Café-Åre-2026-2026-12-12.json'
		);
		expect(exportFilename('日本 旅行', '2026-12-12', 'csv')).toBe('日本-旅行-2026-12-12.csv');
	});

	it('cannot climb out of a folder or hide the file', () => {
		expect(exportFilename('../../etc/passwd', '2026-12-12', 'csv')).toBe(
			'etc-passwd-2026-12-12.csv'
		);
		expect(exportFilename('.hidden', '2026-12-12', 'csv')).toBe('hidden-2026-12-12.csv');
	});

	it('falls back for a name with nothing usable and shortens a long one', () => {
		expect(exportFilename('???', '2026-12-12', 'csv')).toBe('group-2026-12-12.csv');
		expect(exportFilename('x'.repeat(200), '2026-12-12', 'csv')).toBe(
			`${'x'.repeat(80)}-2026-12-12.csv`
		);
	});
});
