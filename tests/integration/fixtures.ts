import type { RecordModel } from 'pocketbase';
import { adminClient, USER_PASSWORD, type createUser } from './harness.js';

export type TestUser = Awaited<ReturnType<typeof createUser>>;

export type TestGroup = {
	group: RecordModel;
	/** The linked participant of each member, by user id. */
	participantOf: Record<string, RecordModel>;
};

/** A group owned by `owner` with `members` (plus the owner) and a linked participant each. */
export async function createGroup(
	owner: TestUser,
	members: TestUser[] = [],
	fields: Record<string, unknown> = {}
): Promise<TestGroup> {
	const admin = await adminClient();
	const all = [owner, ...members];
	const group = await admin.collection('groups').create({
		name: 'Test group',
		currency: '€',
		currency_code: 'EUR',
		owner: owner.user.id,
		members: all.map((m) => m.user.id),
		...fields
	});
	const participantOf: Record<string, RecordModel> = {};
	for (const member of all) {
		participantOf[member.user.id] = await admin.collection('participants').create({
			group: group.id,
			name: member.user.name,
			user: member.user.id
		});
	}
	return { group, participantOf };
}

export async function addGuest(group: RecordModel, name: string): Promise<RecordModel> {
	const admin = await adminClient();
	return admin.collection('participants').create({ group: group.id, name });
}

/**
 * Creates an expense and its paid-for rows directly with the superuser API, bypassing the write
 * route. `paidFor` amounts must already sum to `amount`.
 */
export async function createExpense(
	group: RecordModel,
	paidBy: RecordModel,
	paidFor: { participant: RecordModel; shares?: number; amount: number }[],
	fields: Record<string, unknown> = {}
): Promise<{ expense: RecordModel; rows: RecordModel[] }> {
	const admin = await adminClient();
	const amount = paidFor.reduce((sum, p) => sum + p.amount, 0);
	const expense = await admin.collection('expenses').create({
		group: group.id,
		expense_date: '2026-09-01',
		title: 'Dinner',
		amount,
		paid_by: paidBy.id,
		split_mode: 'EVENLY',
		recurrence_rule: 'NONE',
		rev: 1,
		...fields
	});
	const rows = [];
	for (const p of paidFor) {
		rows.push(
			await admin.collection('expense_paid_for').create({
				expense: expense.id,
				participant: p.participant.id,
				shares: p.shares ?? 100,
				amount: p.amount
			})
		);
	}
	return { expense, rows };
}

/** A 1x1 transparent PNG. */
/** A one-page PDF, valid enough for PocketBase's type sniffing and a browser's viewer. */
export function tinyPdf(): Blob {
	const body = [
		'%PDF-1.4',
		'1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
		'2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
		'3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >> endobj',
		'trailer << /Root 1 0 R >>',
		'%%EOF',
		''
	].join('\n');
	return new Blob([body], { type: 'application/pdf' });
}

export function tinyPng(): Blob {
	const bytes = Uint8Array.from(
		atob(
			'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
		),
		(c) => c.charCodeAt(0)
	);
	return new Blob([bytes], { type: 'image/png' });
}

/**
 * Deletes an account the way a user ends up with one gone: the route schedules it, then the date
 * is moved into the past and the purge job removes it.
 */
export async function deleteAccountNow(user: TestUser): Promise<void> {
	await user.pb.send('/api/bananasplit/account', {
		method: 'DELETE',
		body: { password: USER_PASSWORD }
	});
	const admin = await adminClient();
	await admin.collection('users').update(user.user.id, {
		delete_at: new Date(Date.now() - 1000).toISOString().replace('T', ' ')
	});
	await admin.send('/api/crons/purgeDeletedAccounts', { method: 'POST', requestKey: null });
	for (let attempt = 0; attempt < 100; attempt++) {
		const gone = await admin
			.collection('users')
			.getOne(user.user.id)
			.then(
				() => false,
				() => true
			);
		if (gone) return;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error('the purge job did not remove the account');
}

/**
 * Removes an expense for good, as the purge job does once a soft-deleted expense is past its date
 * (bananasplit#177): the delete hook writes its tombstone.
 */
export async function purgeExpense(expenseId: string): Promise<void> {
	const admin = await adminClient();
	await admin.collection('expenses').delete(expenseId);
}
