import { isRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const authStore = vi.hoisted(() => ({ token: '', record: null as unknown }));
vi.mock('#lib/pocketbase.js', () => ({ pb: { authStore } }));

import { load } from './+page.js';

function target(): { status: number; location: string } {
	try {
		load();
	} catch (thrown) {
		if (isRedirect(thrown)) return thrown;
		throw thrown;
	}
	throw new Error('load did not redirect');
}

describe('the index page', () => {
	beforeEach(() => {
		authStore.token = '';
		authStore.record = null;
	});

	it('sends a stored session to the groups', () => {
		authStore.token = 'token';
		authStore.record = { id: 'u1' };
		expect(target()).toMatchObject({ status: 307, location: '/groups' });
	});

	it('sends everyone else to the landing page', () => {
		expect(target().location).toBe('/landing');
	});

	it('needs both the token and the user: half a session is none', () => {
		authStore.token = 'token';
		expect(target().location).toBe('/landing');
		authStore.token = '';
		authStore.record = { id: 'u1' };
		expect(target().location).toBe('/landing');
	});
});
