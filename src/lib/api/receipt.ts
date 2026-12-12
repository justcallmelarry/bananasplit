import type { Receipt } from '#lib/documents/receipt.js';
import { errorStatus, isNetworkError } from '#lib/pb-errors.js';
import { pb } from '#lib/pocketbase.js';

/** Creating an expense from a receipt photo (bananasplit#43). Needs a connection. */

export type ReceiptProblem = 'offline' | 'nothing' | 'unavailable' | 'failed';

export class ReceiptError extends Error {
	constructor(readonly problem: ReceiptProblem) {
		super(problem);
	}
}

/** Asks the server what an uploaded, not yet attached picture says. */
export async function readReceipt(documentId: string): Promise<Receipt> {
	try {
		return await pb.send<Receipt>('/api/bananasplit/ai/receipt', {
			method: 'POST',
			body: { documentId },
			requestKey: null
		});
	} catch (err) {
		if (isNetworkError(err)) throw new ReceiptError('offline');
		const status = errorStatus(err);
		if (status === 422) throw new ReceiptError('nothing');
		if (status === 403 || status === 502 || status === 503) throw new ReceiptError('unavailable');
		throw new ReceiptError('failed');
	}
}
