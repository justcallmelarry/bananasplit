/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('the app PocketBase client', () => {
	it('does not let the SDK clear the session on a 401', () => {
		const source = readFileSync(new URL('./pocketbase.ts', import.meta.url), 'utf8');
		expect(source).toContain('pb.autoClearAuthStore(false)');
	});
});
