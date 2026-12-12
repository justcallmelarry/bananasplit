import { describe, expect, it } from 'vitest';
import { swipeStep } from './swipe.js';

describe('swipeStep', () => {
	it('shows the next document when dragging left, and the previous when dragging right', () => {
		expect(swipeStep(-120, 4, false)).toBe(1);
		expect(swipeStep(120, 4, false)).toBe(-1);
	});

	it('mirrors in right-to-left layouts', () => {
		expect(swipeStep(-120, 4, true)).toBe(-1);
		expect(swipeStep(120, 4, true)).toBe(1);
	});

	it('ignores short drags and taps', () => {
		expect(swipeStep(30, 0, false)).toBe(0);
		expect(swipeStep(0, 0, false)).toBe(0);
	});

	it('ignores mostly vertical drags', () => {
		expect(swipeStep(80, 90, false)).toBe(0);
		expect(swipeStep(-60, 200, false)).toBe(0);
	});
});
