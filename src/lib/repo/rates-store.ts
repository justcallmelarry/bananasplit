import { lookupRate, type RateLookup, type RateQuery } from '../rates/rate-cache.js';
import type { StoreContext } from './context.js';

/** Exchange rate lookups for the expense form, saved on the device so they also work offline. */
export class RatesStore {
	constructor(private readonly ctx: StoreContext) {}

	lookup(query: RateQuery): Promise<RateLookup> {
		const { db, remote, now, signals } = this.ctx;
		return lookupRate(db, remote, query, { now, online: signals.online ? signals.online() : true });
	}
}
