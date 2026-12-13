/// <reference types="node" />
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createExpense, createGroup, tinyPdf, tinyPng, type TestUser } from './fixtures.js';
import {
	adminClient,
	client,
	createUser,
	pbUrl,
	restartPocketBase,
	setRateLimitBypass
} from './harness.js';

const ROUTE = '/api/bananasplit/ai/receipt';
const KEY = 'sk-test-key';

type Upstream = { status: number; body?: unknown; raw?: string; drop?: boolean };
type Seen = { headers: IncomingMessage['headers']; body: Record<string, unknown> };

let server: Server;
let reply: Upstream = { status: 200 };
const seen: Seen[] = [];

/** The provider's chat completion for a model that answers with `content`. */
const completion = (content: unknown): Upstream => ({
	status: 200,
	body: { choices: [{ message: { role: 'assistant', content: JSON.stringify(content) } }] }
});

const goodAnswer = {
	amount: 23.45,
	categoryId: 'food-and-drink.groceries',
	date: '2026-03-04',
	title: ' K-Market   Kamppi '
};

function configure(env: Record<string, string> = {}) {
	const { port } = server.address() as { port: number };
	return restartPocketBase({
		ENABLE_EXPENSE_DOCUMENTS: '1',
		ENABLE_RECEIPT_EXTRACT: '1',
		OPENAI_API_KEY: KEY,
		OPENAI_BASE_URL: `http://127.0.0.1:${port}/v1/`,
		...env
	});
}

beforeAll(async () => {
	server = createServer((req, res) => {
		let text = '';
		req.on('data', (chunk) => (text += chunk));
		req.on('end', () => {
			seen.push({ headers: req.headers, body: text ? JSON.parse(text) : {} });
			if (reply.drop) {
				req.socket.destroy();
				return;
			}
			res.writeHead(reply.status, { 'content-type': 'application/json' });
			res.end(reply.raw ?? JSON.stringify(reply.body ?? {}));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	await configure();
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function setup(groupFields: Record<string, unknown> = {}) {
	const owner = await createUser(undefined, { name: 'Olive' });
	const member = await createUser(undefined, { name: 'Mia' });
	const outsider = await createUser(undefined, { name: 'Otto' });
	const made = await createGroup(owner, [member], groupFields);
	return { owner, member, outsider, ...made, olive: made.participantOf[owner.user.id] };
}

async function upload(user: TestUser, groupId: string): Promise<RecordModel> {
	const body = new FormData();
	body.append('group', groupId);
	body.append('file', tinyPng(), 'receipt.png');
	return user.pb.collection('expense_documents').create(body);
}

const extract = (user: TestUser, documentId: unknown) =>
	user.pb.send<{ amount: number; categoryId: string; date: string; title: string }>(ROUTE, {
		method: 'POST',
		body: { documentId }
	});

async function failure(promise: Promise<unknown>) {
	try {
		await promise;
	} catch (err) {
		if (err instanceof ClientResponseError) return err;
		throw err;
	}
	throw new Error('expected the request to fail');
}

async function categoryId(key: string) {
	const admin = await adminClient();
	return (
		await admin.collection('categories').getFirstListItem(admin.filter('key = {:k}', { k: key }))
	).id;
}

describe('POST /api/bananasplit/ai/receipt', () => {
	it('reads the picture with the model and returns a draft for the form', async () => {
		const s = await setup();
		const document = await upload(s.member, s.group.id);
		reply = completion(goodAnswer);
		const before = seen.length;

		const result = await extract(s.member, document.id);
		expect(result).toEqual({
			amount: 2345,
			categoryId: await categoryId('food-and-drink.groceries'),
			date: '2026-03-04',
			title: 'K-Market Kamppi'
		});

		expect(seen).toHaveLength(before + 1);
		const { headers, body } = seen.at(-1)!;
		expect(headers.authorization).toBe(`Bearer ${KEY}`);
		expect(body).toMatchObject({
			model: 'gpt-5-nano',
			response_format: { type: 'json_schema', json_schema: { name: 'receipt', strict: true } }
		});
		const [system, user] = body.messages as { role: string; content: unknown }[];
		expect(system.content).toContain('food-and-drink.groceries');
		expect(system.content).toContain('uncategorized.general');
		const parts = user.content as { type: string; image_url?: { url: string } }[];
		expect(parts.map((p) => p.type)).toEqual(['text', 'image_url']);
		expect(parts[1].image_url!.url).toMatch(/^data:image\/png;base64,iVBORw0KGgo/);
	});

	it('converts the amount with the currency of the group and falls back to the general category', async () => {
		const s = await setup({ currency: '¥', currency_code: 'JPY' });
		const document = await upload(s.owner, s.group.id);
		reply = completion({ ...goodAnswer, amount: 1480, categoryId: 'made-up' });
		expect(await extract(s.owner, document.id)).toMatchObject({
			amount: 1480,
			categoryId: await categoryId('uncategorized.general')
		});
	});

	it('leaves out a date that cannot be right', async () => {
		const s = await setup();
		const document = await upload(s.owner, s.group.id);
		reply = completion({ ...goodAnswer, date: '2999-01-01' });
		expect((await extract(s.owner, document.id)).date).toBe('');
	});

	it('uses the model of the environment', async () => {
		await configure({ OPENAI_MODEL_RECEIPT_EXTRACT: 'vision-large' });
		const s = await setup();
		const document = await upload(s.owner, s.group.id);
		reply = completion(goodAnswer);
		await extract(s.owner, document.id);
		expect(seen.at(-1)!.body.model).toBe('vision-large');
		await configure();
	});

	describe('when the answer is not usable', () => {
		const cases: [string, Upstream][] = [
			['not JSON', { status: 200, body: { choices: [{ message: { content: 'sorry, no' } }] } }],
			['a JSON string', completion('hello')],
			['missing fields', completion({ amount: 5 })],
			['a zero amount', completion({ ...goodAnswer, amount: 0 })],
			['an amount as text', completion({ ...goodAnswer, amount: '23.45' })],
			['no choices', { status: 200, body: { choices: [] } }]
		];
		it.each(cases)('says nothing could be read: %s', async (name, answer) => {
			const s = await setup();
			const document = await upload(s.owner, s.group.id);
			reply = answer;
			const err = await failure(extract(s.owner, document.id));
			expect(err.status).toBe(name === 'no choices' ? 502 : 422);
		});

		it('says the reader is unavailable when the provider fails or hangs up', async () => {
			const s = await setup();
			const document = await upload(s.owner, s.group.id);
			for (const answer of [
				{ status: 500, body: { error: 'boom' } },
				{ status: 0, drop: true }
			]) {
				reply = answer;
				const err = await failure(extract(s.owner, document.id));
				expect(err.status).toBe(502);
				expect(err.response.data.receipt.code).toBe('unavailable');
			}
		});

		it('names the problem for the nothing-extracted case', async () => {
			const s = await setup();
			const document = await upload(s.owner, s.group.id);
			reply = completion({ nonsense: true });
			const err = await failure(extract(s.owner, document.id));
			expect(err.response.data.receipt.code).toBe('nothingExtracted');
		});
	});

	describe('who may ask', () => {
		it('refuses a picture of a group the caller is not in, and one that does not exist, alike', async () => {
			const s = await setup();
			const document = await upload(s.owner, s.group.id);
			reply = completion(goodAnswer);
			const before = seen.length;
			expect((await failure(extract(s.outsider, document.id))).status).toBe(404);
			expect((await failure(extract(s.outsider, 'doesnotexist12345'))).status).toBe(404);
			expect(seen).toHaveLength(before);
		});

		it('refuses a picture that already belongs to an expense', async () => {
			const s = await setup();
			const document = await upload(s.owner, s.group.id);
			const admin = await adminClient();
			const { expense } = await createExpense(s.group, s.olive, [
				{ participant: s.olive, amount: 100 }
			]);
			await admin.collection('expense_documents').update(document.id, { expense: expense.id });
			const before = seen.length;
			const err = await failure(extract(s.owner, document.id));
			expect(err.status).toBe(400);
			expect(err.response.data.documentId.code).toBe('attached');
			expect(seen).toHaveLength(before);
		});

		it('refuses a PDF without calling the provider (bananasplit#142)', async () => {
			const s = await setup();
			const body = new FormData();
			body.append('group', s.group.id);
			body.append('file', tinyPdf(), 'invoice.pdf');
			const document = await s.owner.pb.collection('expense_documents').create(body);
			const before = seen.length;
			const err = await failure(extract(s.owner, document.id));
			expect(err.status).toBe(400);
			expect(err.response.data.documentId.code).toBe('notImage');
			expect(seen).toHaveLength(before);
		});

		it('refuses a group scheduled for deletion', async () => {
			const s = await setup();
			const document = await upload(s.owner, s.group.id);
			const admin = await adminClient();
			await admin
				.collection('groups')
				.update(s.group.id, { delete_at: '2030-01-01 00:00:00.000Z' });
			expect((await failure(extract(s.owner, document.id))).status).toBe(423);
		});

		it('needs a document id, and a signed-in verified user', async () => {
			const s = await setup();
			for (const id of [undefined, '', 5, null]) {
				expect((await failure(extract(s.owner, id))).status).toBe(400);
			}
			expect((await failure(client().send(ROUTE, { method: 'POST', body: {} }))).status).toBe(401);
		});
	});

	describe('when it is switched off or not set up', () => {
		it('is refused with 403 when the flag is off, without calling the provider', async () => {
			await configure({ ENABLE_RECEIPT_EXTRACT: '' });
			const s = await setup();
			const document = await upload(s.owner, s.group.id);
			const before = seen.length;
			expect((await failure(extract(s.owner, document.id))).status).toBe(403);
			expect(seen).toHaveLength(before);
		});

		it('is refused with 403 when documents are off', async () => {
			await configure({ ENABLE_EXPENSE_DOCUMENTS: '' });
			const s = await setup();
			expect((await failure(extract(s.owner, 'whatever'))).status).toBe(403);
		});

		it('says 503 without an API key, and is not offered in the config', async () => {
			await configure({ OPENAI_API_KEY: '' });
			const s = await setup();
			const document = await upload(s.owner, s.group.id);
			expect((await failure(extract(s.owner, document.id))).status).toBe(503);
			const config = await (await fetch(`${pbUrl()}/api/bananasplit/config`)).json();
			expect(config.enableReceiptExtract).toBe(false);
		});

		it('is offered in the config only with the flag, documents and a key', async () => {
			for (const [env, expected] of [
				[{}, true],
				[{ ENABLE_RECEIPT_EXTRACT: '' }, false],
				[{ ENABLE_EXPENSE_DOCUMENTS: '' }, false],
				[{ OPENAI_API_KEY: '' }, false]
			] as const) {
				await configure(env);
				const config = await (await fetch(`${pbUrl()}/api/bananasplit/config`)).json();
				expect(config.enableReceiptExtract, JSON.stringify(env)).toBe(expected);
			}
			await configure();
		});
	});

	it('never puts the key in an answer', async () => {
		const s = await setup();
		const document = await upload(s.owner, s.group.id);
		reply = completion(goodAnswer);
		expect(JSON.stringify(await extract(s.owner, document.id))).not.toContain(KEY);
		reply = { status: 500, body: { error: `bad key ${KEY}` } };
		const err = await failure(extract(s.owner, document.id));
		expect(JSON.stringify(err.response)).not.toContain(KEY);
	});
});

describe('rate limit', () => {
	it('allows 10 requests per 10 minutes per IP on the AI routes, ahead of the general rule', async () => {
		const s = await setup();
		const document = await upload(s.owner, s.group.id);
		reply = completion(goodAnswer);
		await setRateLimitBypass(false);
		try {
			const statuses: number[] = [];
			for (let i = 0; i < 11; i++) {
				statuses.push(
					await extract(s.owner, document.id).then(
						() => 200,
						(err: ClientResponseError) => err.status
					)
				);
			}
			expect(statuses.slice(0, 10).every((status) => status === 200)).toBe(true);
			expect(statuses[10]).toBe(429);
		} finally {
			await setRateLimitBypass(true);
		}
	});
});
