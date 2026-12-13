import { pb } from '../pocketbase.js';

/** The endpoints of this account's push subscriptions, to tell whether this browser is one. */
export async function listPushEndpoints(): Promise<string[]> {
	const { endpoints } = await pb.send<{ endpoints: string[] }>(
		'/api/bananasplit/push/subscriptions',
		{
			method: 'GET',
			requestKey: null
		}
	);
	return endpoints;
}

export const registerPush = (subscription: PushSubscriptionJSON, label: string) =>
	pb.send('/api/bananasplit/push/subscribe', {
		method: 'POST',
		body: { ...subscription, label },
		requestKey: null
	});

export const unregisterPush = (endpoint: string) =>
	pb.send('/api/bananasplit/push/unsubscribe', {
		method: 'POST',
		body: { endpoint },
		requestKey: null
	});

export const sendTestPush = (endpoint: string, delayed: boolean) =>
	pb.send('/api/bananasplit/push/test', {
		method: 'POST',
		body: { endpoint, delayed },
		requestKey: null
	});
