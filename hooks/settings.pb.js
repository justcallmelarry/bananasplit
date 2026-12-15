/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Applies deployment settings from env vars on every boot. Env wins over values edited in the
// admin UI; unset vars leave the stored setting alone. `serve` applies pending migrations after
// bootstrap, so migrations that set these values must honour the same env vars.
onBootstrap((e) => {
	e.next();

	const { parseBool } = require(`${__hooks}/lib/env.js`);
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

	const proxyHeaders = env('TRUSTED_PROXY_HEADERS');
	if (proxyHeaders) {
		settings.trustedProxy.headers = proxyHeaders
			.split(',')
			.map((header) => header.trim())
			.filter(Boolean);
	}
	const hideControls = env('HIDE_ADMIN_CONTROLS');
	if (hideControls) settings.meta.hideControls = parseBool(hideControls);

	const logDays = env('LOGS_MAX_DAYS');
	if (logDays) {
		const n = parseInt(logDays, 10);
		if (!Number.isInteger(n) || n <= 0) throw new Error(`Invalid LOGS_MAX_DAYS: ${logDays}`);
		settings.logs.maxDays = n;
	}

	const backupCron = env('BACKUP_CRON');
	if (backupCron) settings.backups.cron = backupCron;
	const backupKeep = env('BACKUP_MAX_KEEP');
	if (backupKeep) {
		const n = parseInt(backupKeep, 10);
		if (!Number.isInteger(n) || n <= 0) throw new Error(`Invalid BACKUP_MAX_KEEP: ${backupKeep}`);
		settings.backups.cronMaxKeep = n;
	}
	const s3Bucket = env('BACKUP_S3_BUCKET');
	if (s3Bucket) {
		settings.backups.s3.enabled = true;
		settings.backups.s3.bucket = s3Bucket;
		settings.backups.s3.region = env('BACKUP_S3_REGION') || '';
		settings.backups.s3.endpoint = env('BACKUP_S3_ENDPOINT') || '';
		settings.backups.s3.accessKey = env('BACKUP_S3_ACCESS_KEY') || '';
		settings.backups.s3.secret = env('BACKUP_S3_SECRET') || '';
		settings.backups.s3.forcePathStyle = parseBool(env('BACKUP_S3_FORCE_PATH_STYLE'));
	}

	e.app.save(settings);

	// First run: with no superuser at all, create one from the environment. Never touches an
	// existing account, so the variables can stay set (or be removed) afterwards.
	const superuserEmail = env('SUPERUSER_EMAIL');
	const superuserPassword = env('SUPERUSER_PASSWORD');
	if (superuserEmail && superuserPassword && e.app.countRecords('_superusers') === 0) {
		const superuser = new Record(e.app.findCollectionByNameOrId('_superusers'));
		superuser.set('email', superuserEmail);
		superuser.set('password', superuserPassword);
		e.app.save(superuser);
	}

	// The new sign-in mail is opt-in and this variable decides it on every boot, like the feature
	// flags (true|yes|1|on enables). The users collection does not exist yet on a fresh database;
	// its migration reads the variable too. Turning it off forgets the stored origins.
	const alert = parseBool(env('ENABLE_NEW_SIGNIN_ALERT'));
	let users = null;
	try {
		users = e.app.findCollectionByNameOrId('users');
	} catch (_) {}
	if (users && users.authAlert.enabled !== alert) {
		users.authAlert.enabled = alert;
		e.app.save(users);
		if (!alert) e.app.db().newQuery('DELETE FROM {{_authOrigins}}').execute();
	}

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
