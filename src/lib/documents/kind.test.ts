import { describe, expect, it } from 'vitest';
import { isPdfFileName, uploadedName } from './kind.js';

describe('document kind', () => {
	it('tells a PDF by its extension', () => {
		expect(isPdfFileName('invoice_a1b2c3d4e5.pdf')).toBe(true);
		expect(isPdfFileName('SCAN_A1B2C3D4E5.PDF')).toBe(true);
		expect(isPdfFileName('receipt_a1b2c3d4e5.jpg')).toBe(false);
		expect(isPdfFileName('')).toBe(false);
	});

	it('drops the suffix PocketBase adds', () => {
		expect(uploadedName('invoice_a1b2c3d4e5.pdf')).toBe('invoice.pdf');
		expect(uploadedName('hotel_bill_march_0123456789.pdf')).toBe('hotel_bill_march.pdf');
		expect(uploadedName('plain.pdf')).toBe('plain.pdf');
	});
});
