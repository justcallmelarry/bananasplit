/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Applies deployment settings from env vars on every boot. Env wins over values edited in the
// admin UI; unset vars leave the stored setting alone. `serve` applies pending migrations after
// bootstrap, so migrations that set these values must honour the same env vars.
onBootstrap((e) => {
	e.next();

	const env = (key) => {
		const value = $os.getenv(key);
		return value === '' ? undefined : value;
	};
	const settings = e.app.settings();

	const appUrl = env('APP_URL');
	if (appUrl) settings.meta.appURL = appUrl.replace(/\/+$/, '');
	const senderAddress = env('MAIL_SENDER_ADDRESS');
	if (senderAddress) settings.meta.senderAddress = senderAddress;
	const senderName = env('MAIL_SENDER_NAME');
	if (senderName) settings.meta.senderName = senderName;

	const smtpHost = env('SMTP_HOST');
	if (smtpHost) {
		settings.smtp.enabled = true;
		settings.smtp.host = smtpHost;
		const port = parseInt(env('SMTP_PORT') || '587', 10);
		if (!Number.isInteger(port) || port <= 0)
			throw new Error(`Invalid SMTP_PORT: ${env('SMTP_PORT')}`);
		settings.smtp.port = port;
		settings.smtp.username = env('SMTP_USERNAME') || '';
		settings.smtp.password = env('SMTP_PASSWORD') || '';
		const tls = (env('SMTP_TLS') || '').toLowerCase();
		settings.smtp.tls = tls === 'true' || tls === '1';
	}

	e.app.save(settings);

	const days = env('AUTH_TOKEN_DAYS');
	if (days) {
		const n = parseInt(days, 10);
		if (!Number.isInteger(n) || n <= 0) throw new Error(`Invalid AUTH_TOKEN_DAYS: ${days}`);
		const users = e.app.findCollectionByNameOrId('users');
		if (users.authToken.duration !== n * 86400) {
			users.authToken.duration = n * 86400;
			e.app.save(users);
		}
	}
});
