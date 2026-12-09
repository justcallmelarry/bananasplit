import { afterAll, beforeAll } from 'vitest';
import { startPocketBase, stopPocketBase } from './harness.js';

beforeAll(async () => {
	await startPocketBase();
});

afterAll(async () => {
	await stopPocketBase();
});
