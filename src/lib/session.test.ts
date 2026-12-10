import { describe, expect, it } from 'vitest';
import { refreshDue, SESSION_REFRESH_MS } from './session.js';

describe('refreshDue', () => {
	it('is due when the app has not refreshed yet', () => {
		expect(refreshDue(0, Date.now())).toBe(true);
	});

	it('waits 15 minutes after the last refresh', () => {
		const last = 1_000_000_000;
		expect(SESSION_REFRESH_MS).toBe(15 * 60 * 1000);
		expect(refreshDue(last, last + SESSION_REFRESH_MS - 1)).toBe(false);
		expect(refreshDue(last, last + SESSION_REFRESH_MS)).toBe(true);
	});
});
