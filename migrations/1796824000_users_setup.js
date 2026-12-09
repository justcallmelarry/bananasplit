/// <reference path="../pocketbase/pb_data/types.d.ts" />

const LOCALE_PATTERN = '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$';

function emailTemplate(intro, href, button, outro) {
	return [
		'<p>Hello,</p>',
		`<p>${intro}</p>`,
		'<p>',
		`  <a class="btn" href="${href}" target="_blank" rel="noopener">${button}</a>`,
		'</p>',
		`<p>Or open this link: <a href="${href}">${href}</a></p>`,
		`<p><i>${outro}</i></p>`,
		'<p>',
		'  Thanks,<br/>',
		'  {APP_NAME}',
		'</p>'
	].join('\n');
}

migrate(
	(app) => {
		const users = app.findCollectionByNameOrId('users');

		const name = users.fields.getByName('name');
		name.max = 50;
		name.required = true;

		users.fields.add(
			new TextField({ name: 'locale', max: 35, pattern: LOCALE_PATTERN }),
			new TextField({ name: 'format_locale', max: 35, pattern: LOCALE_PATTERN }),
			new SelectField({ name: 'currency_display', values: ['symbol', 'code'], maxSelect: 1 })
		);

		const password = users.fields.getByName('password');
		password.min = 8;
		// PocketBase caps this at 71 (bcrypt input limit).
		password.max = 71;

		users.passwordAuth.identityFields = ['email'];
		// hooks/settings.pb.js applies the same env vars, but on a fresh DB this migration runs after
		// that hook.
		const tokenDays = parseInt($os.getenv('AUTH_TOKEN_DAYS'), 10);
		users.authToken.duration = (tokenDays > 0 ? tokenDays : 30) * 86400;

		users.verificationTemplate.subject = 'Verify your {APP_NAME} email';
		users.verificationTemplate.body = emailTemplate(
			'Thanks for signing up for {APP_NAME}. Confirm your email address to start splitting.',
			'{APP_URL}/confirm-verification/{TOKEN}',
			'Verify email',
			"If you didn't sign up, you can ignore this email."
		);
		users.resetPasswordTemplate.subject = 'Reset your {APP_NAME} password';
		users.resetPasswordTemplate.body = emailTemplate(
			'Someone asked to reset the password of your {APP_NAME} account.',
			'{APP_URL}/confirm-password-reset/{TOKEN}',
			'Reset password',
			"If you didn't ask to reset your password, you can ignore this email."
		);
		users.confirmEmailChangeTemplate.subject = 'Confirm your new {APP_NAME} email address';
		users.confirmEmailChangeTemplate.body = emailTemplate(
			'Confirm this address as the new email of your {APP_NAME} account.',
			'{APP_URL}/confirm-email-change/{TOKEN}',
			'Confirm new email',
			"If you didn't ask to change your email address, you can ignore this email."
		);

		app.save(users);

		const settings = app.settings();
		settings.meta.appName = 'bananasplit';
		settings.meta.senderName = $os.getenv('MAIL_SENDER_NAME') || 'bananasplit';
		settings.rateLimits.enabled = true;
		settings.rateLimits.rules = [
			{ label: '*:auth', audience: '', duration: 60, maxRequests: 10 },
			{ label: '*:authRefresh', audience: '', duration: 60, maxRequests: 30 },
			{ label: '*:requestVerification', audience: '', duration: 600, maxRequests: 5 },
			{ label: '*:requestPasswordReset', audience: '', duration: 600, maxRequests: 5 },
			{ label: '*:requestEmailChange', audience: '', duration: 600, maxRequests: 5 },
			{ label: '*:confirmVerification', audience: '', duration: 600, maxRequests: 20 },
			{ label: '*:confirmPasswordReset', audience: '', duration: 600, maxRequests: 20 },
			{ label: '*:confirmEmailChange', audience: '', duration: 600, maxRequests: 20 },
			{ label: 'users:create', audience: '@guest', duration: 3600, maxRequests: 10 },
			{ label: '*:create', audience: '', duration: 5, maxRequests: 20 },
			{ label: '/api/batch', audience: '', duration: 1, maxRequests: 3 },
			{ label: '/api/', audience: '', duration: 10, maxRequests: 300 }
		];
		app.save(settings);
	},
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		users.fields.removeByName('locale');
		users.fields.removeByName('format_locale');
		users.fields.removeByName('currency_display');
		const name = users.fields.getByName('name');
		name.max = 255;
		name.required = false;
		users.fields.getByName('password').max = 0;
		users.authToken.duration = 432000;
		app.save(users);

		const settings = app.settings();
		settings.rateLimits.enabled = false;
		app.save(settings);
	}
);
