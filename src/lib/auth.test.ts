import { beforeEach, describe, expect, it, vi } from 'vitest';

const pb = vi.hoisted(() => {
	const store = {
		token: 'old-token',
		record: { id: 'u1', verified: true } as unknown,
		listeners: [] as ((token: string, record: unknown) => void)[],
		onChange(listener: (token: string, record: unknown) => void) {
			this.listeners.push(listener);
		},
		save(token: string, record: unknown) {
			this.token = token;
			this.record = record;
			for (const listener of this.listeners) listener(token, record);
		},
		clear() {
			this.save('', null);
		}
	};
	return { authStore: store, send: vi.fn() };
});
vi.mock('./pocketbase.js', () => ({ pb }));

import { auth } from './auth.svelte.js';

describe('auth.refresh', () => {
	beforeEach(() => {
		pb.authStore.save('old-token', { id: 'u1', verified: true });
		pb.send.mockReset();
	});

	it('stores the fresh token and record', async () => {
		pb.send.mockResolvedValue({ token: 'new-token', record: { id: 'u1', verified: true } });
		expect(await auth.refresh()).toBe('ok');
		expect(pb.authStore.token).toBe('new-token');
	});

	it('keeps the session when the answer arrives without a body, as when the page is being left', async () => {
		pb.send.mockResolvedValue({});
		expect(await auth.refresh()).toBe('offline');
		expect(pb.authStore.token).toBe('old-token');
		expect(auth.hasSession).toBe(true);
	});
});
