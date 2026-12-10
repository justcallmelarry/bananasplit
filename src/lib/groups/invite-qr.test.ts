import { beforeEach, describe, expect, it, vi } from 'vitest';

const toDataURL = vi.fn(async (_text: string, _options: object) => 'data:image/png;base64,AAAA');
vi.mock('qrcode', () => ({ toDataURL }));

import { inviteQrDataUrl } from './invite-qr.js';

describe('inviteQrDataUrl', () => {
	beforeEach(() => toDataURL.mockClear());

	it('encodes exactly the link it is given and returns an image', async () => {
		const url = 'https://split.example/invite/abcdefghijklmnopqrstuvwxyz012345';
		expect(await inviteQrDataUrl(url)).toBe('data:image/png;base64,AAAA');
		expect(toDataURL).toHaveBeenCalledOnce();
		expect(toDataURL.mock.calls[0][0]).toBe(url);
	});

	it('leaves the colours alone so the code stays dark on white in both themes', async () => {
		await inviteQrDataUrl('https://split.example/invite/x');
		expect(toDataURL.mock.calls[0][1]).not.toHaveProperty('color');
	});
});
