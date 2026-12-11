import type { TestUser } from '../api.js';
import { expect, test as base } from '../fixtures.js';
import { Device, type OpenOptions } from './device.js';

type OpenDevice = (user: TestUser, options?: OpenOptions) => Promise<Device>;

/**
 * `device(user)` opens a signed-in browser profile that can go offline and restart. On failure the
 * IndexedDB of each device is attached to the report.
 */
export const test = base.extend<{ device: OpenDevice }>({
	device: async ({}, use, testInfo) => {
		const devices: Device[] = [];
		await use(async (user, options) => {
			const device = await Device.open(user, options);
			devices.push(device);
			return device;
		});
		for (const [index, device] of devices.entries()) {
			if (testInfo.status !== testInfo.expectedStatus) {
				const dump = await device.dumpIndexedDb().catch((error) => ({ error: String(error) }));
				await testInfo.attach(`indexeddb-${index}.json`, {
					body: JSON.stringify(dump, null, 2),
					contentType: 'application/json'
				});
			}
			await device.close();
		}
	}
});

export { expect };
