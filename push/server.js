import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { WebPushError, sendNotification } from 'web-push';

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_MESSAGES = 500;
const MAX_PAYLOAD_BYTES = 3072;
const CONCURRENCY = 10;
const TTL_SECONDS = 24 * 60 * 60;
const SEND_TIMEOUT_MS = 10_000;

const digest = (value) => createHash('sha256').update(value).digest();

function secretMatches(given, expected) {
	return typeof given === 'string' && timingSafeEqual(digest(given), digest(expected));
}

/** A push service is a public https host: never an address inside the helper's own network. */
function isPublicHttpsEndpoint(endpoint) {
	let url;
	try {
		url = new URL(endpoint);
	} catch {
		return false;
	}
	const host = url.hostname;
	return url.protocol === 'https:' && host.includes('.') && !isIP(host.replace(/^\[|\]$/g, ''));
}

class RequestError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

async function readJson(request) {
	const chunks = [];
	let size = 0;
	for await (const chunk of request) {
		size += chunk.length;
		if (size > MAX_BODY_BYTES) throw new RequestError(413, 'body too large');
		chunks.push(chunk);
	}
	try {
		return JSON.parse(Buffer.concat(chunks).toString('utf8'));
	} catch {
		throw new RequestError(400, 'body is not JSON');
	}
}

function reply(response, status, body) {
	response.writeHead(status, { 'content-type': 'application/json' });
	response.end(JSON.stringify(body));
}

function validMessage(message, allowPrivateEndpoints) {
	const subscription = message?.subscription;
	const keys = subscription?.keys;
	if (
		typeof subscription?.endpoint !== 'string' ||
		typeof keys?.p256dh !== 'string' ||
		typeof keys?.auth !== 'string' ||
		message.payload === undefined
	) {
		return false;
	}
	return allowPrivateEndpoints || isPublicHttpsEndpoint(subscription.endpoint);
}

/**
 * The sender. `POST /send` takes `{ messages: [{ subscription, payload }] }` and answers
 * `{ results: [{ status }] }` in the same order, `status` being `ok`, `gone` (the push service
 * says the subscription no longer exists: 404 or 410) or `failed`. Stateless: nothing is stored.
 *
 * `send` and `sendOptions` exist for tests; `allowPrivateEndpoints` lifts the public-host check so
 * a test can aim at a local stub.
 */
export function createApp({
	secret,
	vapid,
	send = sendNotification,
	sendOptions = {},
	allowPrivateEndpoints = false
}) {
	if (!secret) throw new Error('A shared secret is required.');

	async function deliver(message) {
		if (!validMessage(message, allowPrivateEndpoints)) return { status: 'failed' };
		const payload =
			typeof message.payload === 'string' ? message.payload : JSON.stringify(message.payload);
		if (Buffer.byteLength(payload) > MAX_PAYLOAD_BYTES) return { status: 'failed' };
		try {
			await send(message.subscription, payload, {
				vapidDetails: vapid,
				TTL: TTL_SECONDS,
				timeout: SEND_TIMEOUT_MS,
				...sendOptions
			});
			return { status: 'ok' };
		} catch (err) {
			const gone = err instanceof WebPushError && [404, 410].includes(err.statusCode);
			return { status: gone ? 'gone' : 'failed' };
		}
	}

	async function deliverAll(messages) {
		const results = new Array(messages.length);
		let next = 0;
		const worker = async () => {
			while (next < messages.length) {
				const index = next++;
				results[index] = await deliver(messages[index]);
			}
		};
		await Promise.all(Array.from({ length: Math.min(CONCURRENCY, messages.length) }, worker));
		return results;
	}

	return createServer(async (request, response) => {
		try {
			const path = new URL(request.url, 'http://localhost').pathname;
			if (request.method === 'GET' && path === '/healthz')
				return reply(response, 200, { ok: true });
			if (path !== '/send') return reply(response, 404, { error: 'not found' });
			if (request.method !== 'POST') return reply(response, 405, { error: 'method not allowed' });
			if (!secretMatches(request.headers['x-push-secret'], secret)) {
				return reply(response, 401, { error: 'unauthorized' });
			}
			const body = await readJson(request);
			const messages = body?.messages;
			if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
				throw new RequestError(400, `messages must hold 1 to ${MAX_MESSAGES} entries`);
			}
			return reply(response, 200, { results: await deliverAll(messages) });
		} catch (err) {
			if (err instanceof RequestError) return reply(response, err.status, { error: err.message });
			console.error(err);
			return reply(response, 500, { error: 'internal error' });
		}
	});
}
