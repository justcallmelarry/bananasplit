import { pb } from '#lib/pocketbase.js';

export type RateEntry = { date: string; base: string; quote: string; rate: number };

/**
 * The rate of 1 `base` in `quote` on `date` (`YYYY-MM-DD`), through the server's proxy. An empty
 * list means there is none; `date` of the entry is the day it is from, which can be earlier than
 * asked. A newer call cancels the one before it (the SDK's request key), which then rejects with
 * an abort error.
 */
export const fetchRate = (input: { date: string; base: string; quote: string }) =>
	pb.send<RateEntry[]>(`/api/bananasplit/rates?${new URLSearchParams(input)}`, {
		method: 'GET',
		requestKey: 'bananasplit:rate'
	});
