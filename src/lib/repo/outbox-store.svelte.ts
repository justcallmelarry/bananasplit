import { m } from '../i18n/index.svelte.js';
import {
	answerRateOffer,
	listOps,
	removeOp,
	resolveConflict,
	retryOp,
	type ConflictResolution
} from '../db/outbox.js';
import { getCurrencyFromGroup } from '../currency.js';
import type { GroupRow } from '../db/types.js';
import type { PendingChange, RateOffer } from '../pending-changes.svelte.js';
import { withRate } from '../outbox/rate-refresh.js';
import { newRecordId } from '../records.js';
import { OutboxRunner, type RunnerDeps, type RunResult } from '../outbox/runner.js';
import type { OutboxOp } from '../outbox/types.js';
import { Live } from './live.svelte.js';
import type { StoreContext } from './context.js';

type OutboxView = { ops: OutboxOp[]; groups: Map<string, GroupRow> };

const EMPTY: OutboxView = { ops: [], groups: new Map() };

function offerOf(op: OutboxOp, group: GroupRow | undefined): RateOffer | undefined {
	const { payload } = op;
	if (op.rateOffer == null || !payload?.originalCurrency || !group?.currency_code) return undefined;
	const currency = getCurrencyFromGroup(group);
	const result = withRate(payload, op.rateOffer, currency, op.expense);
	if (result.kind !== 'changed') return undefined;
	return {
		base: payload.originalCurrency,
		quote: currency.code,
		rate: op.rateOffer,
		current: payload.conversionRate ?? 0,
		before: result.before,
		after: result.after,
		currency: result.inGroupCurrency ? currency.code : payload.originalCurrency,
		scaledShares: result.scaledShares
	};
}

const VERB = {
	create: 'Outbox.added',
	update: 'Outbox.edited',
	delete: 'Outbox.deleted',
	restore: 'Outbox.restored'
} as const;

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
					return { ops, groups: new Map(groups.map((g) => [g.id, g])) };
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
		const { ops, groups } = this.view.value;
		return ops.map((op) => ({
			id: op.opId,
			label: m(VERB[op.type], { title: op.title }),
			group: groups.get(op.group)?.name,
			groupId: op.group,
			expenseId: op.expense,
			type: op.type,
			state: op.status,
			failure: op.failure,
			error: op.lastError || undefined,
			rateSource: op.rateSource ?? undefined,
			rateOffer: offerOf(op, groups.get(op.group)),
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

	/** Takes the fresher rate for a held change, or keeps the one it has, and sends it either way. */
	async answerRate(opId: string, answer: 'use' | 'keep'): Promise<void> {
		const op = this.opFor(opId);
		if (!op) return;
		await answerRateOffer(this.ctx.db, op.seq as number, answer);
		void this.kick();
	}

	async resolve(opId: string, kind: ConflictResolution['kind']): Promise<void> {
		const op = this.opFor(opId);
		if (!op) return;
		const resolution: ConflictResolution =
			kind === 'restore-as-new'
				? { kind, newId: newRecordId() }
				: kind === 'restore-and-keep-mine'
					? { kind, newOpId: newRecordId() }
					: { kind };
		await resolveConflict(this.ctx.db, op.seq as number, resolution);
		if (kind !== 'take-theirs') void this.kick();
	}

	dispose() {
		this.runner.dispose();
		this.view.dispose();
	}
}
