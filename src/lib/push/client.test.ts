import { describe, expect, it } from 'vitest';
import { applicationServerKey } from './client.js';

describe('applicationServerKey', () => {
	it('decodes the base64url public key to its bytes', () => {
		const bytes = Uint8Array.from({ length: 65 }, (_, i) => (i * 7 + 4) % 256);
		const key = Buffer.from(bytes).toString('base64url');
		expect(applicationServerKey(key)).toEqual(bytes);
	});

	it('handles the characters that differ from plain base64', () => {
		expect(applicationServerKey('-_8')).toEqual(Uint8Array.from([251, 255]));
	});
});
