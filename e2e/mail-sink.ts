// A throwaway mail server for the e2e suite: an SMTP sink that PocketBase (in its container)
// sends to, and a small HTTP API the tests read the mails from. Playwright starts it as its
// `webServer`, so every worker shares it.
import { createServer as createSmtp } from 'node:net';
import { createServer as createHttp } from 'node:http';

const smtpPort = Number(process.env.E2E_SMTP_PORT ?? 2525);
const apiPort = Number(process.env.E2E_MAIL_API_PORT ?? 2526);
type Mail = { to: string[]; subject: string; body: string; receivedAt: number };
const mails: Mail[] = [];

function decodeQuotedPrintable(text: string) {
	const bytes = text
		.replace(/=\r?\n/g, '')
		.replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
	return Buffer.from(bytes, 'latin1').toString('utf8');
}

function parse(raw: string, to: string[]): Mail {
	const subject = /^Subject: (.*)$/im.exec(raw)?.[1]?.trim() ?? '';
	const body = /quoted-printable/i.test(raw) ? decodeQuotedPrintable(raw) : raw;
	return { to, subject, body, receivedAt: Date.now() };
}

const smtp = createSmtp((socket) => {
	let buffer = '';
	let inData = false;
	let to: string[] = [];
	const reply = (line: string) => socket.write(`${line}\r\n`);
	socket.on('error', () => {});
	reply('220 e2e-sink ESMTP');
	socket.on('data', (chunk) => {
		buffer += chunk.toString('latin1');
		for (;;) {
			if (inData) {
				const end = buffer.indexOf('\r\n.\r\n');
				if (end === -1) return;
				const raw = Buffer.from(buffer.slice(0, end), 'latin1').toString('utf8');
				buffer = buffer.slice(end + 5);
				inData = false;
				mails.push(parse(raw.replace(/^\.\./gm, '.'), to));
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
				reply('250-e2e-sink');
				reply('250 8BITMIME');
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
});

const api = createHttp((req, res) => {
	const url = new URL(req.url ?? '/', 'http://localhost');
	if (url.pathname === '/health') return res.end('ok');
	if (url.pathname === '/mails') {
		const to = url.searchParams.get('to');
		const found = to ? mails.filter((m) => m.to.includes(to)) : mails;
		res.setHeader('content-type', 'application/json');
		return res.end(JSON.stringify(found));
	}
	res.statusCode = 404;
	res.end();
});

smtp.listen(smtpPort, '0.0.0.0');
api.listen(apiPort, '127.0.0.1');
