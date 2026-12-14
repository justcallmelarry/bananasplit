/// <reference path="../pocketbase/pb_data/types.d.ts" />

// The users collection's mail templates become content fragments that hooks/mail.pb.js puts in the
// shared layout (hooks/lib/email.js, bananasplit#148). The fragment format is documented there.

const action = (href, button) =>
	[
		`<p><a class="btn" href="${href}">${button}</a></p>`,
		`<p class="link">Or open this link: <a href="${href}">${href}</a></p>`
	].join('\n');

const TEMPLATES = {
	verificationTemplate: {
		subject: 'Verify your {APP_NAME} email',
		body: [
			'<h1>Confirm your email</h1>',
			'<p>Thanks for signing up for {APP_NAME}. Confirm your email address to start splitting.</p>',
			action('{APP_URL}/confirm-verification/{TOKEN}', 'Verify email'),
			'<p class="note">If you didn\'t sign up, you can ignore this email.</p>'
		].join('\n')
	},
	resetPasswordTemplate: {
		subject: 'Reset your {APP_NAME} password',
		body: [
			'<h1>Reset your password</h1>',
			'<p>Someone asked to reset the password of your {APP_NAME} account. Choose a new one with the button below.</p>',
			action('{APP_URL}/confirm-password-reset/{TOKEN}', 'Reset password'),
			'<p class="note">If you didn\'t ask to reset your password, you can ignore this email. Your password stays as it is.</p>'
		].join('\n')
	},
	confirmEmailChangeTemplate: {
		subject: 'Confirm your new {APP_NAME} email address',
		body: [
			'<h1>Confirm your new email</h1>',
			'<p>Confirm this address as the new email of your {APP_NAME} account.</p>',
			action('{APP_URL}/confirm-email-change/{TOKEN}', 'Confirm new email'),
			'<p class="note">If you didn\'t ask to change your email address, you can ignore this email.</p>'
		].join('\n')
	}
};

const AUTH_ALERT = {
	subject: 'New sign-in to your {APP_NAME} account',
	body: [
		'<h1>New sign-in</h1>',
		'<p>Your {APP_NAME} account was just signed in to from a new location:</p>',
		'<p><b>{ALERT_INFO}</b></p>',
		'<p>If this was you, there is nothing to do.</p>',
		'<p class="note">If it wasn\'t you, change your password now: that signs out every other device.</p>'
	].join('\n')
};

const OTP = {
	subject: 'Your {APP_NAME} sign-in code',
	body: [
		'<h1>Your sign-in code</h1>',
		'<p>Enter this code to sign in to {APP_NAME}:</p>',
		'<p><b>{OTP}</b></p>',
		'<p class="note">If you didn\'t ask for a code, you can ignore this email.</p>'
	].join('\n')
};

// What 1796824000_users_setup.js and PocketBase's defaults had, for the down migration.
function previousBody(intro, href, button, outro) {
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
		for (const [key, { subject, body }] of Object.entries(TEMPLATES)) {
			users[key].subject = subject;
			users[key].body = body;
		}
		users.authAlert.emailTemplate.subject = AUTH_ALERT.subject;
		users.authAlert.emailTemplate.body = AUTH_ALERT.body;
		users.otp.emailTemplate.subject = OTP.subject;
		users.otp.emailTemplate.body = OTP.body;
		app.save(users);
	},
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		users.verificationTemplate.body = previousBody(
			'Thanks for signing up for {APP_NAME}. Confirm your email address to start splitting.',
			'{APP_URL}/confirm-verification/{TOKEN}',
			'Verify email',
			"If you didn't sign up, you can ignore this email."
		);
		users.resetPasswordTemplate.body = previousBody(
			'Someone asked to reset the password of your {APP_NAME} account.',
			'{APP_URL}/confirm-password-reset/{TOKEN}',
			'Reset password',
			"If you didn't ask to reset your password, you can ignore this email."
		);
		users.confirmEmailChangeTemplate.body = previousBody(
			'Confirm this address as the new email of your {APP_NAME} account.',
			'{APP_URL}/confirm-email-change/{TOKEN}',
			'Confirm new email',
			"If you didn't ask to change your email address, you can ignore this email."
		);
		users.authAlert.emailTemplate.subject = 'Login from a new location';
		users.authAlert.emailTemplate.body = [
			'<p>Hello,</p>',
			'<p>We noticed a login to your {APP_NAME} account from a new location:</p>',
			'<p><em>{ALERT_INFO}</em></p>',
			"<p><strong>If this wasn't you, you should immediately change your {APP_NAME} account password to revoke access from all other locations.</strong></p>",
			'<p>If this was you, you may disregard this email.</p>',
			'<p>\n  Thanks,<br/>\n  {APP_NAME} team\n</p>'
		].join('\n');
		users.otp.emailTemplate.subject = 'OTP for {APP_NAME}';
		users.otp.emailTemplate.body = [
			'<p>Hello,</p>',
			'<p>Your one-time password is: <strong>{OTP}</strong></p>',
			"<p><i>If you didn't ask for the one-time password, you can ignore this email.</i></p>",
			'<p>\n  Thanks,<br/>\n  {APP_NAME} team\n</p>'
		].join('\n');
		app.save(users);
	}
);
