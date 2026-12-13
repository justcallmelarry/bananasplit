import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createHttpsServer, Agent } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { WebPushError, generateVAPIDKeys } from 'web-push';
import { createApp } from '../server.js';

const SECRET = 'a-shared-secret';
const vapid = { subject: 'mailto:ops@example.com', ...generateVAPIDKeys() };

const base64url = (buffer) => Buffer.from(buffer).toString('base64url');

function receiver() {
	const ecdh = createECDH('prime256v1');
	ecdh.generateKeys();
	const auth = randomBytes(16);
	return {
		ecdh,
		auth,
		keys: { p256dh: base64url(ecdh.getPublicKey()), auth: base64url(auth) }
	};
}

/** RFC 8291 / RFC 8188 aes128gcm: what a browser does with a push message body. */
function decrypt(body, { ecdh, auth }) {
	const salt = body.subarray(0, 16);
	const idLength = body[20];
	const senderKey = body.subarray(21, 21 + idLength);
	const ciphertext = body.subarray(21 + idLength);
	const info = Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), senderKey]);
	const ikm = Buffer.from(hkdfSync('sha256', ecdh.computeSecret(senderKey), auth, info, 32));
	const key = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16));
	const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12));
	const decipher = createDecipheriv('aes-128-gcm', key, nonce);
	decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
	const padded = Buffer.concat([
		decipher.update(ciphertext.subarray(0, ciphertext.length - 16)),
		decipher.final()
	]);
	const end = padded.lastIndexOf(0x02);
	return padded.subarray(0, end).toString('utf8');
}

async function listen(server) {
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	return `http://127.0.0.1:${server.address().port}`;
}

async function post(url, body, secret = SECRET) {
	const response = await fetch(`${url}/send`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...(secret ? { 'x-push-secret': secret } : {}) },
		body: JSON.stringify(body)
	});
	return { status: response.status, body: await response.json() };
}

const subscription = (endpoint, keys = { p256dh: 'p', auth: 'a' }) => ({ endpoint, keys });

describe('with a fake sender', () => {
	let url;
	let server;
	const calls = [];

	before(async () => {
		server = createApp({
			secret: SECRET,
			vapid,
			send: async (sub, payload) => {
				calls.push({ sub, payload });
				if (sub.endpoint.includes('gone-404'))
					throw new WebPushError('gone', 404, {}, '', sub.endpoint);
				if (sub.endpoint.includes('gone-410'))
					throw new WebPushError('gone', 410, {}, '', sub.endpoint);
				if (sub.endpoint.includes('broken'))
					throw new WebPushError('oops', 500, {}, '', sub.endpoint);
				if (sub.endpoint.includes('refused')) throw new Error('ECONNREFUSED');
			}
		});
		url = await listen(server);
	});
	after(() => server.close());

	it('answers 401 without the secret or with a wrong one', async () => {
		const message = { subscription: subscription('https://push.example.com/a'), payload: {} };
		assert.equal((await post(url, { messages: [message] }, '')).status, 401);
		assert.equal((await post(url, { messages: [message] }, 'wrong')).status, 401);
		assert.equal(calls.length, 0);
	});

	it('reports each subscription: ok, gone for 404 and 410, failed otherwise', async () => {
		const endpoints = [
			'https://push.example.com/ok',
			'https://push.example.com/gone-404',
			'https://push.example.com/gone-410',
			'https://push.example.com/broken',
			'https://push.example.com/refused'
		];
		const { status, body } = await post(url, {
			messages: endpoints.map((endpoint) => ({
				subscription: subscription(endpoint),
				payload: { title: 'Hi' }
			}))
		});
		assert.equal(status, 200);
		assert.deepEqual(
			body.results.map((r) => r.status),
			['ok', 'gone', 'gone', 'failed', 'failed']
		);
	});

	it('sends the payload as JSON text', async () => {
		calls.length = 0;
		await post(url, {
			messages: [
				{ subscription: subscription('https://push.example.com/ok'), payload: { title: 'Hi' } }
			]
		});
		assert.equal(calls[0].payload, '{"title":"Hi"}');
	});

	it('fails messages that are malformed or aimed at a private address, and sends nothing for them', async () => {
		calls.length = 0;
		const { body } = await post(url, {
			messages: [
				{ subscription: subscription('http://push.example.com/plain'), payload: {} },
				{ subscription: subscription('https://127.0.0.1/x'), payload: {} },
				{ subscription: subscription('https://[::1]/x'), payload: {} },
				{ subscription: subscription('https://localhost/x'), payload: {} },
				{ subscription: { endpoint: 'https://push.example.com/x' }, payload: {} },
				{ subscription: subscription('https://push.example.com/x'), payload: 'x'.repeat(4000) }
			]
		});
		assert.deepEqual(
			body.results.map((r) => r.status),
			['failed', 'failed', 'failed', 'failed', 'failed', 'failed']
		);
		assert.equal(calls.length, 0);
	});

	it('rejects an empty batch, one that is too large and a body that is not JSON', async () => {
		assert.equal((await post(url, { messages: [] })).status, 400);
		const many = Array.from({ length: 501 }, () => ({
			subscription: subscription('https://push.example.com/x'),
			payload: {}
		}));
		assert.equal((await post(url, { messages: many })).status, 400);
		const response = await fetch(`${url}/send`, {
			method: 'POST',
			headers: { 'x-push-secret': SECRET },
			body: 'nope'
		});
		assert.equal(response.status, 400);
	});

	it('answers a health check without the secret and 404 elsewhere', async () => {
		assert.equal((await fetch(`${url}/healthz`)).status, 200);
		assert.equal((await fetch(`${url}/other`)).status, 404);
		assert.equal((await fetch(`${url}/send`)).status, 405);
	});
});

describe('against a stub push service', () => {
	let directory;
	let stub;
	let cert;
	const received = [];
	let respondWith = 201;

	before(async () => {
		directory = mkdtempSync(join(tmpdir(), 'push-test-'));
		execFileSync(
			'openssl',
			[
				'req',
				'-x509',
				'-newkey',
				'ec',
				'-pkeyopt',
				'ec_paramgen_curve:prime256v1',
				'-nodes',
				'-keyout',
				join(directory, 'key.pem'),
				'-out',
				join(directory, 'cert.pem'),
				'-days',
				'1',
				'-subj',
				'/CN=localhost',
				'-addext',
				'subjectAltName=DNS:localhost'
			],
			{ stdio: 'ignore' }
		);
		cert = readFileSync(join(directory, 'cert.pem'));
		stub = createHttpsServer(
			{ key: readFileSync(join(directory, 'key.pem')), cert },
			(req, res) => {
				const chunks = [];
				req.on('data', (c) => chunks.push(c));
				req.on('end', () => {
					received.push({ headers: req.headers, body: Buffer.concat(chunks), url: req.url });
					res.writeHead(respondWith);
					res.end();
				});
			}
		);
		await new Promise((resolve) => stub.listen(0, 'localhost', resolve));
	});
	after(() => {
		stub.close();
		rmSync(directory, { recursive: true, force: true });
	});

	async function sendThroughHelper(receiverKeys, path) {
		const server = createApp({
			secret: SECRET,
			vapid,
			allowPrivateEndpoints: true,
			sendOptions: { agent: new Agent({ ca: cert }) }
		});
		const url = await listen(server);
		try {
			return await post(url, {
				messages: [
					{
						subscription: subscription(
							`https://localhost:${stub.address().port}${path}`,
							receiverKeys
						),
						payload: { title: 'Trip', body: 'Alice added Pizza, 24.00 € (you owe 12.00 €)' }
					}
				]
			});
		} finally {
			server.close();
		}
	}

	it('encrypts the payload for the subscription and signs the request with the VAPID key', async () => {
		const device = receiver();
		const { body } = await sendThroughHelper(device.keys, '/push/one');
		assert.deepEqual(body.results, [{ status: 'ok' }]);

		const request = received.at(-1);
		assert.equal(request.url, '/push/one');
		assert.equal(request.headers['content-encoding'], 'aes128gcm');
		assert.match(request.headers.authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
		assert.ok(request.headers.authorization.endsWith(`k=${vapid.publicKey}`));
		assert.deepEqual(JSON.parse(decrypt(request.body, device)), {
			title: 'Trip',
			body: 'Alice added Pizza, 24.00 € (you owe 12.00 €)'
		});
	});

	it('maps a 410 from the push service to gone', async () => {
		respondWith = 410;
		const { body } = await sendThroughHelper(receiver().keys, '/push/two');
		assert.deepEqual(body.results, [{ status: 'gone' }]);
		respondWith = 201;
	});

	it('maps a 500 from the push service to failed', async () => {
		respondWith = 500;
		const { body } = await sendThroughHelper(receiver().keys, '/push/three');
		assert.deepEqual(body.results, [{ status: 'failed' }]);
		respondWith = 201;
	});
});
