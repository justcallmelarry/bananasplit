import { expect } from '@playwright/test';
import { baseURL, mailApi } from './env.js';

type Mail = { to: string[]; subject: string; body: string; receivedAt: number };

/** The newest mail to `to` whose subject matches, waiting for it to arrive. */
export async function waitForMail(to: string, subject: RegExp): Promise<Mail> {
	let found: Mail | undefined;
	await expect
		.poll(
			async () => {
				const response = await fetch(`${mailApi}/mails?to=${encodeURIComponent(to)}`);
				const mails = (await response.json()) as Mail[];
				found = mails.filter((mail) => subject.test(mail.subject)).at(-1);
				return found !== undefined;
			},
			{ message: `a mail to ${to} matching ${subject}`, timeout: 15_000 }
		)
		.toBe(true);
	return found as Mail;
}

/** The path of the first app link in a mail, e.g. `/confirm-verification/<token>`. */
export function appLink(mail: Mail, firstSegment: string): string {
	const match = new RegExp(`${baseURL}(/${firstSegment}/[A-Za-z0-9._-]+)`).exec(mail.body);
	if (!match) throw new Error(`No ${firstSegment} link in the mail:\n${mail.body}`);
	return match[1];
}

/** The path and query of the invitation link in a mail, e.g. `/invite/<key>?email=<address>`. */
export function inviteLink(mail: Mail): string {
	const match = new RegExp(`${baseURL}(/invite/[A-Za-z0-9]+(?:\\?[^\\s"<>)]*)?)`).exec(mail.body);
	if (!match) throw new Error(`No invite link in the mail:\n${mail.body}`);
	return match[1];
}

/** Every mail the sink holds for `to`, right now. */
export async function mailsTo(to: string): Promise<Mail[]> {
	const response = await fetch(`${mailApi}/mails?to=${encodeURIComponent(to)}`);
	return (await response.json()) as Mail[];
}
