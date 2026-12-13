import { createApp } from './server.js';

const required = ['PUSH_SERVICE_SECRET', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'];
const missing = required.filter((name) => !process.env[name]?.trim());
if (missing.length > 0) {
	console.error(`Missing environment variables: ${missing.join(', ')}`);
	process.exit(1);
}

const subject = process.env.VAPID_SUBJECT.trim();
if (!/^(mailto:|https:\/\/)/.test(subject)) {
	console.error('VAPID_SUBJECT must start with mailto: or https://');
	process.exit(1);
}

const server = createApp({
	secret: process.env.PUSH_SERVICE_SECRET.trim(),
	vapid: {
		subject,
		publicKey: process.env.VAPID_PUBLIC_KEY.trim(),
		privateKey: process.env.VAPID_PRIVATE_KEY.trim()
	}
});

const port = Number(process.env.PORT) || 8080;
server.listen(port, () => console.log(`bananasplit-push listening on :${port}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
	process.on(signal, () => server.close(() => process.exit(0)));
}
