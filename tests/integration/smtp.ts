/// <reference types="node" />
import { createServer, type Server, type Socket } from 'node:net';

export type CapturedMail = {
	from: string;
	to: string[];
	raw: string;
	subject: string;
	body: string;
};

function decodeQuotedPrintable(text: string): string {
	const bytes = text
		.replace(/=\r?\n/g, '')
		.replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
	return Buffer.from(bytes, 'latin1').toString('utf8');
}

function parse(raw: string, from: string, to: string[]): CapturedMail {
	const subject = /^Subject: (.*)$/im.exec(raw)?.[1]?.trim() ?? '';
	const qp = /quoted-printable/i.test(raw);
	const body = qp ? decodeQuotedPrintable(raw) : raw;
	return { from, to, raw, subject, body };
}

/** A minimal SMTP sink (no TLS, no auth) that keeps every message it receives. */
export class MailCatcher {
	readonly mails: CapturedMail[] = [];
	private server: Server = createServer((socket) => this.handle(socket));
	private sockets = new Set<Socket>();

	async start(): Promise<number> {
		await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
		return (this.server.address() as { port: number }).port;
	}

	async stop() {
		for (const s of this.sockets) s.destroy();
		await new Promise((resolve) => this.server.close(resolve));
	}

	private handle(socket: Socket) {
		this.sockets.add(socket);
		socket.on('close', () => this.sockets.delete(socket));
		socket.on('error', () => {});
		let buffer = '';
		let inData = false;
		let from = '';
		let to: string[] = [];
		const reply = (line: string) => socket.write(`${line}\r\n`);
		reply('220 mailcatcher ESMTP');

		socket.on('data', (chunk) => {
			buffer += chunk.toString('latin1');
			for (;;) {
				if (inData) {
					const end = buffer.indexOf('\r\n.\r\n');
					if (end === -1) return;
					const raw = Buffer.from(buffer.slice(0, end), 'latin1')
						.toString('utf8')
						.replace(/^\.\./gm, '.');
					buffer = buffer.slice(end + 5);
					inData = false;
					this.mails.push(parse(raw, from, to));
					from = '';
					to = [];
					reply('250 OK');
					continue;
				}
				const nl = buffer.indexOf('\r\n');
				if (nl === -1) return;
				const line = buffer.slice(0, nl);
				buffer = buffer.slice(nl + 2);
				const cmd = line.slice(0, 4).toUpperCase();
				if (cmd === 'EHLO') {
					reply('250-mailcatcher');
					reply('250 8BITMIME');
				} else if (cmd === 'HELO') reply('250 mailcatcher');
				else if (cmd === 'MAIL') {
					from = /<(.*)>/.exec(line)?.[1] ?? '';
					reply('250 OK');
				} else if (cmd === 'RCPT') {
					to.push(/<(.*)>/.exec(line)?.[1] ?? '');
					reply('250 OK');
				} else if (cmd === 'DATA') {
					inData = true;
					reply('354 End data with <CR><LF>.<CR><LF>');
				} else if (cmd === 'QUIT') {
					reply('221 Bye');
					socket.end();
				} else reply('250 OK');
			}
		});
	}
}
