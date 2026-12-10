import { describe, expect, it } from 'vitest';
import {
	detectInstallEnvironment,
	mayReloadForUpdate,
	wantsNoServiceWorker
} from './environment.js';

const IPHONE =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID =
	'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36';
const MAC =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';

describe('detectInstallEnvironment', () => {
	it('recognises iPhone and iPad Safari', () => {
		expect(detectInstallEnvironment({ userAgent: IPHONE }, false)).toEqual({
			ios: true,
			standalone: false
		});
	});

	it('recognises an iPad that reports itself as a Mac', () => {
		expect(
			detectInstallEnvironment({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 5 }, false)
				.ios
		).toBe(true);
	});

	it('does not take a desktop Mac or Android for iOS', () => {
		expect(
			detectInstallEnvironment({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 0 }, false)
				.ios
		).toBe(false);
		expect(detectInstallEnvironment({ userAgent: ANDROID }, false).ios).toBe(false);
	});

	it('is standalone by display mode or by the iOS flag', () => {
		expect(detectInstallEnvironment({ userAgent: ANDROID }, true).standalone).toBe(true);
		expect(
			detectInstallEnvironment({ userAgent: IPHONE, standalone: true }, false).standalone
		).toBe(true);
		expect(
			detectInstallEnvironment({ userAgent: IPHONE, standalone: false }, false).standalone
		).toBe(false);
	});
});

describe('mayReloadForUpdate', () => {
	it('allows the first reload and one long after the last', () => {
		expect(mayReloadForUpdate(null, 1_000)).toBe(true);
		expect(mayReloadForUpdate(1_000, 20_000)).toBe(true);
	});

	it('blocks a reload right after another one', () => {
		expect(mayReloadForUpdate(1_000, 5_000)).toBe(false);
	});
});

describe('wantsNoServiceWorker', () => {
	it('detects ?nosw among other parameters', () => {
		expect(wantsNoServiceWorker('?nosw')).toBe(true);
		expect(wantsNoServiceWorker('?a=1&nosw=1')).toBe(true);
		expect(wantsNoServiceWorker('?a=1')).toBe(false);
		expect(wantsNoServiceWorker('')).toBe(false);
	});
});
