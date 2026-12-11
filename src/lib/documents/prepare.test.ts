import { describe, expect, it } from 'vitest';
import { fitWithin, isSupportedImage, jpegName, mimeTypeOf } from './prepare.js';

describe('fitWithin', () => {
	it('leaves pictures that fit alone', () => {
		expect(fitWithin(1200, 800, 2000)).toEqual({ width: 1200, height: 800 });
		expect(fitWithin(2000, 2000, 2000)).toEqual({ width: 2000, height: 2000 });
	});

	it('scales the longest side down to the limit, keeping the proportions', () => {
		expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
		expect(fitWithin(3000, 6000, 2000)).toEqual({ width: 1000, height: 2000 });
	});

	it('never rounds a side to nothing', () => {
		expect(fitWithin(100_000, 10, 2000)).toEqual({ width: 2000, height: 1 });
	});
});

describe('which files are accepted', () => {
	const file = (name: string, type: string) => ({ name, type });

	it('takes the formats the collection takes', () => {
		for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic']) {
			expect(isSupportedImage(file('x', type))).toBe(true);
		}
		expect(isSupportedImage(file('x.pdf', 'application/pdf'))).toBe(false);
		expect(isSupportedImage(file('x.svg', 'image/svg+xml'))).toBe(false);
	});

	it('reads HEIC from the extension when the browser gives no type', () => {
		expect(mimeTypeOf(file('IMG_0001.HEIC', ''))).toBe('image/heic');
		expect(isSupportedImage(file('IMG_0001.heif', ''))).toBe(true);
		expect(isSupportedImage(file('notes.txt', ''))).toBe(false);
	});
});

describe('jpegName', () => {
	it('swaps the extension', () => {
		expect(jpegName('IMG_0001.HEIC')).toBe('IMG_0001.jpg');
		expect(jpegName('a.b.png')).toBe('a.b.jpg');
		expect(jpegName('receipt')).toBe('receipt.jpg');
	});
});
