import 'fake-indexeddb/auto';
import { afterAll, describe, expect, it } from 'vitest';
import { MirrorDb } from '../db/database.js';
import { enqueueOp, listOps, patchOp, removeOp } from '../db/outbox.js';
import type { ExpenseFormValues } from '../schemas.js';
import type { NewOp, OutboxOp } from './types.js';

// Random sequences of user intents, queued with collapsing and replayed in order (with sends that
// are interrupted half way), must leave the server exactly where applying the intents directly
// to a model would.

function mulberry32(seed: number) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const dbs: MirrorDb[] = [];
afterAll(async () => {
	for (const db of dbs) await db.delete();
});

type Server = Map<string, string>;

function send(server: Server, op: OutboxOp) {
	if (op.type === 'create') {
		if (server.has(op.expense)) throw new Error(`create of existing ${op.expense}`);
		server.set(op.expense, (op.payload as unknown as { title: string }).title);
	} else if (op.type === 'update') {
		if (!server.has(op.expense)) throw new Error(`update of missing ${op.expense}`);
		server.set(op.expense, (op.payload as unknown as { title: string }).title);
	} else {
		if (!server.has(op.expense)) throw new Error(`delete of missing ${op.expense}`);
		server.delete(op.expense);
	}
}

describe('outbox collapsing against a model', () => {
	for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
		it(`converges with the directly applied intents (seed ${seed})`, async () => {
			const random = mulberry32(seed);
			const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)];
			const db = new MirrorDb(`property-${seed}`);
			dbs.push(db);

			const server: Server = new Map();
			const model: Server = new Map();
			let created = 0;
			let step = 0;
			let sent = 0;

			const queue = (type: NewOp['type'], expense: string, title: string) =>
				enqueueOp(db, {
					opId: `op-${step}`,
					type,
					group: 'g',
					expense,
					payload: type === 'delete' ? null : ({ title } as unknown as ExpenseFormValues),
					baseRev: type === 'create' ? null : 1,
					title,
					createdAt: step
				});

			for (; step < 300; step++) {
				const live = [...model.keys()];
				const roll = random();
				if (roll < 0.25 || live.length === 0) {
					const id = `e${created++}`;
					model.set(id, `t${step}`);
					await queue('create', id, `t${step}`);
				} else if (roll < 0.55) {
					const id = pick(live);
					model.set(id, `t${step}`);
					await queue('update', id, `t${step}`);
				} else if (roll < 0.7) {
					const id = pick(live);
					model.delete(id);
					await queue('delete', id, 'gone');
				} else if (roll < 0.85) {
					const ops = await listOps(db);
					if (ops.length && !ops.some((o) => o.status === 'syncing')) {
						await patchOp(db, ops[0].seq as number, { status: 'syncing', attempts: 1 });
					}
				} else {
					const syncing = (await listOps(db)).find((o) => o.status === 'syncing');
					if (syncing) {
						send(server, syncing);
						sent++;
						await removeOp(db, syncing.seq as number);
					}
				}
			}

			// a crash mid-send leaves the op syncing; the retry sends it again unchanged
			for (const op of await listOps(db)) {
				send(server, op);
				sent++;
				await removeOp(db, op.seq as number);
			}

			expect([...server.entries()].sort()).toEqual([...model.entries()].sort());
			expect(await listOps(db)).toEqual([]);
			expect(sent).toBeGreaterThan(0);
		});
	}
});
