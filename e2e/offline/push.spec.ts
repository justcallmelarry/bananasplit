import { createGroup, createUser } from '../api.js';
import { baseURL } from '../env.js';
import { expect, test } from './fixtures.js';
import { openGroup } from './actions.js';

// Browsers cannot subscribe to a push service from a test, so the worker is handed a message the
// way the push service would: the Chrome DevTools Protocol delivers it to its `push` event.
test.describe('push notifications', () => {
	test('the service worker shows the server message as a notification, and ignores anything else', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();
		await phone.context.grantPermissions(['notifications'], { origin: baseURL });

		const cdp = await phone.context.newCDPSession(phone.page);
		const registrationId = new Promise<string>((resolve) => {
			cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
				const found = registrations.find((r) => r.scopeURL === `${baseURL}/`);
				if (found) resolve(found.registrationId);
			});
		});
		await cdp.send('ServiceWorker.enable');
		const id = await registrationId;
		const deliver = (data: string) =>
			cdp.send('ServiceWorker.deliverPushMessage', { origin: baseURL, registrationId: id, data });

		await deliver('not a message the app sent');
		const message = JSON.stringify({
			title: 'Trip to Rome',
			body: 'Pat added Pizza, €24.00 (you owe €12.00)',
			url: `/groups/${group.id}/expenses`,
			tag: 'activity-1',
			lang: 'en-US'
		});

		const shown = () =>
			phone.page.evaluate(async () => {
				const registration = await navigator.serviceWorker.getRegistration();
				const notifications = (await registration?.getNotifications()) ?? [];
				return notifications.map((n) => ({ title: n.title, body: n.body, url: n.data?.url }));
			});
		// A worker that was still starting may drop the first message; the tag makes a repeat replace it.
		await expect
			.poll(async () => {
				await deliver(message);
				return shown();
			})
			.toEqual([
				{
					title: 'Trip to Rome',
					body: 'Pat added Pizza, €24.00 (you owe €12.00)',
					url: `/groups/${group.id}/expenses`
				}
			]);
	});
});
