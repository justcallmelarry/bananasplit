import { describe, expect, it } from 'vitest';
import { DOCUMENT_MAX_BYTES } from './limits.js';
import {
	DocumentError,
	fitWithin,
	isPdf,
	isSupportedImage,
	jpegName,
	mimeTypeOf,
	prepareDocument
} from './prepare.js';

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

describe('prepareDocument (bananasplit#142)', () => {
	const problem = async (file: File) => {
		try {
			await prepareDocument(file);
		} catch (err) {
			return err instanceof DocumentError ? err.problem : err;
		}
		return null;
	};

	it('sends a PDF as it is, without a size', async () => {
		const pdf = new File(['%PDF-1.4'], 'invoice.pdf', { type: 'application/pdf' });
		expect(await prepareDocument(pdf)).toEqual({ file: pdf });
	});

	it('gives a PDF the browser left untyped its type, by the extension', async () => {
		const untyped = new File(['%PDF-1.4'], 'Ticket.PDF');
		expect(isPdf(untyped)).toBe(true);
		const { file } = await prepareDocument(untyped);
		expect(file.type).toBe('application/pdf');
		expect(file.name).toBe('Ticket.PDF');
	});

	it('refuses a PDF over the limit, and what is neither a picture nor a PDF', async () => {
		const big = new File([new Uint8Array(DOCUMENT_MAX_BYTES + 1)], 'big.pdf', {
			type: 'application/pdf'
		});
		expect(await problem(big)).toBe('tooLarge');
		expect(await problem(new File(['notes'], 'notes.txt', { type: 'text/plain' }))).toBe(
			'notSupported'
		);
	});
});
