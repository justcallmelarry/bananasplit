import { m } from '../i18n/index.svelte.js';
import { errorStatus, isNetworkError, pbFieldCodes } from '../pb-errors.js';

/** A sentence for a failed invitation by email, from the server's code or the HTTP status. */
export function inviteEmailErrorMessage(err: unknown): string {
	if (isNetworkError(err)) return m('InviteLink.email.errors.offline');
	const codes = pbFieldCodes(err);
	if (codes.limit === 'dailyLimit') return m('InviteLink.email.errors.dailyLimit');
	if (codes.mail === 'sendFailed') return m('InviteLink.email.errors.sendFailed');
	switch (errorStatus(err)) {
		case 403:
			return m('InviteLink.email.errors.off');
		case 404:
			return m('InviteLink.email.errors.notFound');
		case 423:
			return m('InviteLink.email.errors.deleting');
		case 429:
			return m('InviteLink.email.errors.rateLimited');
		default:
			return m('InviteLink.email.errors.failed');
	}
}
