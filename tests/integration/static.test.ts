/// <reference types="node" />
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pbUrl, restartPocketBase } from './harness.js';

let publicDir: string;

beforeAll(async () => {
	publicDir = await mkdtemp(join(tmpdir(), 'bananasplit-public-'));
	await mkdir(join(publicDir, '_app', 'immutable'), { recursive: true });
	await writeFile(join(publicDir, 'index.html'), '<!doctype html><title>shell</title>');
	await writeFile(join(publicDir, 'service-worker.js'), 'self.skipWaiting;');
	await writeFile(join(publicDir, 'manifest.webmanifest'), '{"name":"x"}');
	await writeFile(join(publicDir, '_app', 'version.json'), '{"version":"1"}');
	await writeFile(join(publicDir, '_app', 'immutable', 'app.abc123.js'), 'export {};');
	await restartPocketBase({}, [`--publicDir=${publicDir}`]);
});

afterAll(async () => {
	await rm(publicDir, { recursive: true, force: true });
});

const get = (path: string, init?: RequestInit) => fetch(`${pbUrl()}${path}`, init);

describe('static headers', () => {
	it('caches hashed build output forever', async () => {
		const res = await get('/_app/immutable/app.abc123.js');
		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
	});

	it('makes the service worker, the manifest and version.json revalidate', async () => {
		for (const path of ['/service-worker.js', '/manifest.webmanifest', '/_app/version.json']) {
			const res = await get(path);
			expect(res.status, path).toBe(200);
			expect(res.headers.get('cache-control'), path).toBe('no-cache');
		}
	});

	it('serves the service worker as JavaScript and the manifest as a manifest', async () => {
		expect((await get('/service-worker.js')).headers.get('content-type')).toMatch(/javascript/);
		expect((await get('/manifest.webmanifest')).headers.get('content-type')).toMatch(
			/^application\/manifest\+json/
		);
	});

	it('revalidates the SPA fallback for deep links', async () => {
		const res = await get('/groups/abc/balances');
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toMatch(/text\/html/);
		expect(res.headers.get('cache-control')).toBe('no-cache');
	});

	it('does not let a missing hashed file be cached as immutable', async () => {
		const res = await get('/_app/immutable/gone.deadbeef.js');
		expect(res.headers.get('content-type')).toMatch(/text\/html/);
		expect(res.headers.get('cache-control')).toBe('no-cache');
	});

	it('leaves the API and the admin UI alone', async () => {
		const health = await get('/api/health');
		expect(health.headers.get('cache-control')).not.toBe('no-cache');
		expect(health.headers.get('cache-control') ?? '').not.toMatch(/immutable/);
		const admin = await get('/_/');
		expect(admin.headers.get('cache-control')).not.toBe('no-cache');
	});

	it('sets nothing on writes', async () => {
		const res = await get('/api/bananasplit/config', { method: 'POST' });
		expect(res.headers.get('cache-control')).toBeNull();
	});
});
