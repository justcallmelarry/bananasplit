import { m } from '../i18n/index.svelte.js';
import {
	listOps,
	removeOp,
	resolveConflict,
	retryOp,
	type ConflictResolution
} from '../db/outbox.js';
import type { PendingChange } from '../pending-changes.svelte.js';
import { newRecordId } from '../records.js';
import { OutboxRunner, type RunnerDeps, type RunResult } from '../outbox/runner.js';
import type { OutboxOp } from '../outbox/types.js';
import { Live } from './live.svelte.js';
import type { StoreContext } from './context.js';

type OutboxView = { ops: OutboxOp[]; groupNames: Map<string, string> };

const EMPTY: OutboxView = { ops: [], groupNames: new Map() };

const VERB = { create: 'Outbox.added', update: 'Outbox.edited', delete: 'Outbox.deleted' } as const;

/** The queued changes of the signed-in user, the runner that sends them and what the user can do to them. */
export class OutboxStore {
	/** A run is sending right now. */
	running = $state(false);
	private readonly view: Live<OutboxView>;
	private readonly runner: OutboxRunner;

	constructor(
		private readonly ctx: StoreContext,
		deps: Pick<RunnerDeps, 'onGroupSettled'>
	) {
		const { db } = ctx;
		this.view = new Live(
			() =>
				db.transaction('r', [db.outbox, db.groups], async (): Promise<OutboxView> => {
					const [ops, groups] = await Promise.all([listOps(db), db.groups.toArray()]);
					return { ops, groupNames: new Map(groups.map((g) => [g.id, g.name])) };
				}),
			EMPTY
		);
		this.runner = new OutboxRunner({
			db,
			remote: ctx.remote,
			userId: ctx.userId,
			signals: ctx.signals,
			locks: ctx.locks,
			onRunning: (running) => (this.running = running),
			...deps
		});
	}

	get ops() {
		return this.view.value.ops;
	}

	get ready() {
		return this.view.ready;
	}

	/** The changes as the sync sheet and the navbar list them. */
	get items(): PendingChange[] {
		const { ops, groupNames } = this.view.value;
		return ops.map((op) => ({
			id: op.opId,
			label: m(VERB[op.type], { title: op.title }),
			group: groupNames.get(op.group),
			groupId: op.group,
			expenseId: op.expense,
			type: op.type,
			state: op.status,
			failure: op.failure,
			error: op.lastError || undefined,
			rateSource: op.rateSource ?? undefined,
			createdAt: op.createdAt
		}));
	}

	opFor(opId: string): OutboxOp | undefined {
		return this.ops.find((op) => op.opId === opId);
	}

	/** Sends what is waiting; safe to call at any time and as often as needed. */
	kick(): Promise<RunResult> {
		return this.runner.kick();
	}

	async retry(opId: string): Promise<void> {
		const op = this.opFor(opId);
		if (!op) return;
		await retryOp(this.ctx.db, op.seq as number);
		void this.kick();
	}

	async discard(opId: string): Promise<void> {
		const op = this.opFor(opId);
		if (op) await removeOp(this.ctx.db, op.seq as number);
	}

	async resolve(opId: string, kind: ConflictResolution['kind']): Promise<void> {
		const op = this.opFor(opId);
		if (!op) return;
		const resolution: ConflictResolution =
			kind === 'restore-as-new' ? { kind, newId: newRecordId() } : { kind };
		await resolveConflict(this.ctx.db, op.seq as number, resolution);
		if (kind !== 'take-theirs') void this.kick();
	}

	dispose() {
		this.runner.dispose();
		this.view.dispose();
	}
}
