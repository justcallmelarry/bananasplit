import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText } from './clipboard.js';

function fakeDocument(copy: () => boolean) {
	const field = {
		value: '',
		style: {} as Record<string, string>,
		setAttribute: vi.fn(),
		select: vi.fn(),
		remove: vi.fn()
	};
	const body = { append: vi.fn() };
	vi.stubGlobal('document', {
		createElement: vi.fn(() => field),
		body,
		activeElement: null,
		execCommand: vi.fn(copy)
	});
	return { field, body };
}

afterEach(() => vi.unstubAllGlobals());

describe('copyText', () => {
	it('uses the clipboard API when there is one', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal('navigator', { clipboard: { writeText } });
		await expect(copyText('hello')).resolves.toBe(true);
		expect(writeText).toHaveBeenCalledWith('hello');
	});

	it('falls back to copying from a hidden field when the API is missing', async () => {
		vi.stubGlobal('navigator', {});
		const { field, body } = fakeDocument(() => true);
		await expect(copyText('hello')).resolves.toBe(true);
		expect(field.value).toBe('hello');
		expect(body.append).toHaveBeenCalledWith(field);
		expect(field.select).toHaveBeenCalled();
		expect(field.remove).toHaveBeenCalled();
	});

	it('falls back when the API refuses, and reports a failed copy', async () => {
		vi.stubGlobal('navigator', {
			clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }
		});
		const { field } = fakeDocument(() => false);
		await expect(copyText('hello')).resolves.toBe(false);
		expect(field.remove).toHaveBeenCalled();
	});

	it('reports a failure outside a browser', async () => {
		vi.stubGlobal('navigator', {});
		await expect(copyText('hello')).resolves.toBe(false);
	});
});
