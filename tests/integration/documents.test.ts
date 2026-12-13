/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { PocketBaseRemote } from '../../src/lib/repo/pb-remote.js';
import { RemoteUploadError } from '../../src/lib/repo/remote.js';
import { createGroup, tinyPdf, tinyPng, type TestUser } from './fixtures.js';
import { adminClient, createUser, pbUrl, restartPocketBase, sql } from './harness.js';

const DAY = 86_400_000;
const dateValue = (ms: number) => new Date(ms).toISOString().replace('T', ' ');

function form(groupId: string, extra: Record<string, string> = {}): FormData {
	const f = new FormData();
	f.append('group', groupId);
	f.append('file', tinyPng(), 'receipt.png');
	f.append('width', '1');
	f.append('height', '1');
	for (const [key, value] of Object.entries(extra)) f.append(key, value);
	return f;
}

const upload = (user: TestUser, groupId: string) =>
	user.pb.collection('expense_documents').create(form(groupId));

async function rejection(promise: Promise<unknown>): Promise<ClientResponseError> {
	try {
		await promise;
	} catch (err) {
		expect(err).toBeInstanceOf(ClientResponseError);
		return err as ClientResponseError;
	}
	throw new Error('expected a rejection');
}

async function setup() {
	const owner = await createUser(undefined, { name: 'Olive' });
	const member = await createUser(undefined, { name: 'Mia' });
	const outsider = await createUser(undefined, { name: 'Otto' });
	const { group, participantOf } = await createGroup(owner, [member]);
	return { owner, member, outsider, group, olive: participantOf[owner.user.id] };
}

async function fileStatus(doc: RecordModel, token: string | null, thumb = false) {
	const query = new URLSearchParams();
	if (token) query.set('token', token);
	if (thumb) query.set('thumb', '100x100');
	const res = await fetch(`${pbUrl()}/api/files/expense_documents/${doc.id}/${doc.file}?${query}`);
	await res.arrayBuffer();
	return res.status;
}

/** File removal after a delete is not part of the request, so give it a moment. */
async function fileGone(doc: RecordModel, token: string) {
	await expect.poll(() => fileStatus(doc, token), { timeout: 5000 }).toBe(404);
}

/** Starts a cron job. PocketBase runs it in the background, so callers poll for its effect. */
async function runCron(id: string) {
	const admin = await adminClient();
	await admin.send(`/api/crons/${id}`, { method: 'POST', requestKey: null });
}

describe('thumbnail sizes (bananasplit#80)', () => {
	it('serves a 256x256 thumbnail next to the 100x100 one, and the original for a size not declared', async () => {
		const s = await setup();
		const doc = await upload(s.member, s.group.id);
		const token = await s.member.pb.files.getToken();
		const bytes = async (thumb?: string) => {
			const query = new URLSearchParams({ token });
			if (thumb) query.set('thumb', thumb);
			const res = await fetch(
				`${pbUrl()}/api/files/expense_documents/${doc.id}/${doc.file}?${query}`
			);
			expect(res.status).toBe(200);
			return new Uint8Array(await res.arrayBuffer());
		};
		const original = await bytes();
		const small = await bytes('100x100');
		const large = await bytes('256x256');
		expect(large).not.toEqual(original);
		expect(large).not.toEqual(small);
		expect(await bytes('999x999')).toEqual(original);
	});
});

describe('uploading with the feature on', () => {
	it('lets members upload and view, and keeps everyone else out', async () => {
		const s = await setup();
		const doc = await upload(s.member, s.group.id);
		expect(doc).toMatchObject({ expense: '', width: 1, height: 1 });

		await rejection(upload(s.outsider, s.group.id));

		const memberToken = await s.member.pb.files.getToken();
		const outsiderToken = await s.outsider.pb.files.getToken();
		expect(await fileStatus(doc, null)).not.toBe(200);
		expect(await fileStatus(doc, outsiderToken)).not.toBe(200);
		expect(await fileStatus(doc, memberToken)).toBe(200);
		expect(await fileStatus(doc, memberToken, true)).toBe(200);
	});

	it('lets a member delete an unattached upload and removes its file', async () => {
		const s = await setup();
		const doc = await upload(s.member, s.group.id);
		const token = await s.member.pb.files.getToken();
		await s.member.pb.collection('expense_documents').delete(doc.id);
		await fileGone(doc, token);
	});
});

describe('PDFs (bananasplit#142)', () => {
	it('accepts a PDF without a size, serves it, and the original for any thumbnail', async () => {
		const s = await setup();
		const body = new FormData();
		body.append('group', s.group.id);
		body.append('file', tinyPdf(), 'hotel invoice.pdf');
		const doc = await s.member.pb.collection('expense_documents').create(body);
		expect(doc).toMatchObject({ expense: '', width: 0, height: 0 });
		expect(doc.file).toMatch(/^hotel_invoice_[a-z0-9]{10}\.pdf$/);

		const token = await s.member.pb.files.getToken();
		const url = (thumb?: string) =>
			`${pbUrl()}/api/files/expense_documents/${doc.id}/${doc.file}?token=${token}${thumb ? `&thumb=${thumb}` : ''}`;
		const original = await fetch(url());
		expect(original.status).toBe(200);
		expect(original.headers.get('content-type')).toContain('application/pdf');
		const bytes = new Uint8Array(await original.arrayBuffer());
		const thumb = await fetch(url('256x256'));
		expect(new Uint8Array(await thumb.arrayBuffer())).toEqual(bytes);
	});

	it('still refuses other types', async () => {
		const s = await setup();
		const body = new FormData();
		body.append('group', s.group.id);
		body.append('file', new Blob(['just some notes'], { type: 'text/plain' }), 'notes.txt');
		const err = await rejection(s.member.pb.collection('expense_documents').create(body));
		expect(err.status).toBe(400);
		expect(err.response.data.file).toBeDefined();
	});
});

describe('cleaning up abandoned uploads', () => {
	it('deletes only unattached documents older than a day, files included', async () => {
		const s = await setup();
		const admin = await adminClient();
		const staleLoose = await upload(s.member, s.group.id);
		const freshLoose = await upload(s.member, s.group.id);
		const staleAttached = await upload(s.member, s.group.id);
		await s.member.pb.send(`/api/bananasplit/groups/${s.group.id}/expenses`, {
			method: 'POST',
			body: {
				expenseDate: '2026-02-03',
				title: 'Dinner',
				amount: 1000,
				paidBy: s.olive.id,
				paidFor: [{ participant: s.olive.id, shares: 100 }],
				splitMode: 'EVENLY',
				documents: [staleAttached.id]
			}
		});
		for (const doc of [staleLoose, staleAttached]) {
			sql(
				'UPDATE expense_documents SET created = ? WHERE id = ?',
				dateValue(Date.now() - 2 * DAY),
				doc.id
			);
		}
		const token = await admin.files.getToken();

		const crons = await admin.crons.getFullList();
		expect(crons.map((cron) => cron.id)).toContain('pruneOrphanDocuments');
		await runCron('pruneOrphanDocuments');

		const left = async () =>
			(
				await admin.collection('expense_documents').getFullList({
					filter: admin.filter('group = {:g}', { g: s.group.id }),
					requestKey: null
				})
			)
				.map((doc) => doc.id)
				.sort();
		await expect.poll(left, { timeout: 5000 }).toEqual([freshLoose.id, staleAttached.id].sort());
		await fileGone(staleLoose, token);
		expect(await fileStatus(freshLoose, token)).toBe(200);
		expect(await fileStatus(staleAttached, token)).toBe(200);
	});
});

describe('deleting a group', () => {
	it('removes the files of its documents', async () => {
		const s = await setup();
		const admin = await adminClient();
		const loose = await upload(s.member, s.group.id);
		const attached = await upload(s.member, s.group.id);
		await s.member.pb.send(`/api/bananasplit/groups/${s.group.id}/expenses`, {
			method: 'POST',
			body: {
				expenseDate: '2026-02-03',
				title: 'Dinner',
				amount: 1000,
				paidBy: s.olive.id,
				paidFor: [{ participant: s.olive.id, shares: 100 }],
				splitMode: 'EVENLY',
				documents: [attached.id]
			}
		});
		const token = await admin.files.getToken();
		expect(await fileStatus(loose, token)).toBe(200);
		expect(await fileStatus(attached, token)).toBe(200);

		await admin.collection('groups').update(s.group.id, { delete_at: dateValue(Date.now() - DAY) });
		await runCron('purgeDeletedGroups');

		await fileGone(loose, token);
		await fileGone(attached, token);
		expect(
			await admin.collection('expense_documents').getFullList({
				filter: admin.filter('group = {:g}', { g: s.group.id })
			})
		).toEqual([]);
	});
});

describe('with the feature off', () => {
	it('refuses uploads from members but not from the superuser', async () => {
		await restartPocketBase({ ENABLE_EXPENSE_DOCUMENTS: '' });
		const s = await setup();
		const err = await rejection(upload(s.member, s.group.id));
		expect(err.status).toBe(403);

		const admin = await adminClient();
		await admin.collection('expense_documents').create(form(s.group.id));
	});
});

describe('with a cap per group', () => {
	it('refuses uploads past the cap, per group', async () => {
		await restartPocketBase({ MAX_DOCUMENTS_PER_GROUP: '2' });
		const s = await setup();
		const other = await createGroup(s.owner);
		await upload(s.member, s.group.id);
		await upload(s.owner, s.group.id);

		const err = await rejection(upload(s.member, s.group.id));
		expect(err.status).toBe(400);
		expect(err.response.data.file.code).toBe('groupLimit');

		await upload(s.owner, other.group.id);

		const doc = (await (await adminClient()).collection('expense_documents').getFullList())[0];
		await s.owner.pb.collection('expense_documents').delete(doc.id);
		await upload(s.member, s.group.id);
	});
});

describe('pictures picked offline (bananasplit#60)', () => {
	it('accepts an upload under an id the device chose, and replays it as already there', async () => {
		const s = await setup();
		const remote = new PocketBaseRemote(s.member.pb);
		const upload = {
			id: 'offlinepic00001',
			group: s.group.id,
			file: new Blob([tinyPng()], { type: 'image/png' }),
			name: 'receipt.png',
			width: 1,
			height: 1
		};

		await remote.uploadDocument(upload);
		const stored = await s.member.pb.collection('expense_documents').getOne(upload.id);
		expect(stored).toMatchObject({ id: upload.id, group: s.group.id, expense: '', width: 1 });

		await expect(remote.uploadDocument(upload)).resolves.toBeUndefined();
		expect(
			await s.member.pb.collection('expense_documents').getFullList({
				filter: s.member.pb.filter('group = {:g}', { g: s.group.id })
			})
		).toHaveLength(1);
	});

	it('attaches an upload with a chosen id to the expense that lists it', async () => {
		const s = await setup();
		const remote = new PocketBaseRemote(s.member.pb);
		await remote.uploadDocument({
			id: 'offlinepic00002',
			group: s.group.id,
			file: new Blob([tinyPng()], { type: 'image/png' }),
			name: 'receipt.png',
			width: 1,
			height: 1
		});
		const written = await s.member.pb.send(`/api/bananasplit/groups/${s.group.id}/expenses`, {
			method: 'POST',
			body: {
				expenseDate: '2026-02-03',
				title: 'Dinner',
				amount: 1000,
				paidBy: s.olive.id,
				paidFor: [{ participant: s.olive.id, shares: 100 }],
				splitMode: 'EVENLY',
				documents: ['offlinepic00002']
			}
		});
		expect(written.expand.expense_documents_via_expense.map((d: RecordModel) => d.id)).toEqual([
			'offlinepic00002'
		]);
	});

	it('turns a refusal into a RemoteUploadError instead of retrying it', async () => {
		const s = await setup();
		const remote = new PocketBaseRemote(s.outsider.pb);
		await expect(
			remote.uploadDocument({
				id: 'offlinepic00003',
				group: s.group.id,
				file: new Blob([tinyPng()], { type: 'image/png' }),
				name: 'receipt.png',
				width: 1,
				height: 1
			})
		).rejects.toBeInstanceOf(RemoteUploadError);
	});
});
