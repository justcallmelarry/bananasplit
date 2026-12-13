import { listPushEndpoints, registerPush, sendTestPush, unregisterPush } from '../api/push.js';

export type EnableOutcome = 'enabled' | 'denied' | 'unsupported';

/** Whether this browser can receive web push at all (iOS only inside a Home Screen app). */
export function pushSupported(): boolean {
	return (
		typeof navigator !== 'undefined' &&
		typeof window !== 'undefined' &&
		'serviceWorker' in navigator &&
		'PushManager' in window &&
		'Notification' in window
	);
}

/** The VAPID public key in the base64url form `subscribe` wants as bytes. */
export function applicationServerKey(key: string): Uint8Array<ArrayBuffer> {
	const base64 = key
		.replace(/-/g, '+')
		.replace(/_/g, '/')
		.padEnd(Math.ceil(key.length / 4) * 4, '=');
	return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

async function browserSubscription(): Promise<PushSubscription | null> {
	const registration = await navigator.serviceWorker.getRegistration();
	return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Whether this browser is subscribed and the server knows it under the signed-in account. */
export async function pushEnabledHere(): Promise<boolean> {
	if (!pushSupported() || Notification.permission !== 'granted') return false;
	const subscription = await browserSubscription();
	if (!subscription) return false;
	return (await listPushEndpoints()).includes(subscription.endpoint);
}

/** Asks for permission (this must run from a click), subscribes and registers with the server. */
export async function enablePush(publicKey: string): Promise<EnableOutcome> {
	if (!pushSupported()) return 'unsupported';
	const permission =
		Notification.permission === 'default'
			? await Notification.requestPermission()
			: Notification.permission;
	if (permission !== 'granted') return 'denied';

	const registration = await navigator.serviceWorker.getRegistration();
	if (!registration) return 'unsupported';
	const key = applicationServerKey(publicKey);
	let subscription = await registration.pushManager.getSubscription();
	try {
		subscription ??= await registration.pushManager.subscribe({
			userVisibleOnly: true,
			applicationServerKey: key
		});
	} catch (err) {
		if (!(err instanceof DOMException) || err.name !== 'InvalidStateError') throw err;
		await subscription?.unsubscribe();
		subscription = await registration.pushManager.subscribe({
			userVisibleOnly: true,
			applicationServerKey: key
		});
	}
	await registerPush(subscription.toJSON(), navigator.userAgent.slice(0, 200));
	return 'enabled';
}

/** Turns notifications off for this browser, on the server and in the browser. */
export async function disablePush(): Promise<void> {
	const subscription = pushSupported() ? await browserSubscription() : null;
	if (!subscription) return;
	await unregisterPush(subscription.endpoint);
	await subscription.unsubscribe();
}

/** A test notification to this browser, now or (sent by the server) 30 seconds later. */
export async function testPush(delayed: boolean): Promise<void> {
	const subscription = await browserSubscription();
	if (!subscription) throw new Error('This browser has no push subscription.');
	await sendTestPush(subscription.endpoint, delayed);
}

/**
 * Sign-out: stops this browser getting the account's notifications. Best effort and quick; a
 * browser that stays registered is moved to the next account that turns notifications on here.
 */
export async function detachPush(): Promise<void> {
	try {
		await Promise.race([disablePush(), new Promise<void>((resolve) => setTimeout(resolve, 2000))]);
	} catch {
		// offline, or already signed out
	}
}
