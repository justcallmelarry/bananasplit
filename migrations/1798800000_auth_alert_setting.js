/// <reference path="../pocketbase/pb_data/types.d.ts" />

// The "new sign-in" mail is opt-in (bananasplit#154). PocketBase's auth alert mails a user who signs
// in from an origin (IP and user agent fingerprint) it has not seen, and remembers origins in the
// system collection `_authOrigins`. It is off unless ENABLE_NEW_SIGNIN_ALERT turns it on; the same
// variable is applied on every boot by hooks/settings.pb.js, and a fresh database runs this
// migration after that hook, so it reads the variable too.

migrate(
	(app) => {
		const enabled = ['true', 'yes', '1', 'on'].includes(
			String($os.getenv('ENABLE_NEW_SIGNIN_ALERT') || '')
				.trim()
				.toLowerCase()
		);
		const users = app.findCollectionByNameOrId('users');
		users.authAlert.enabled = enabled;
		app.save(users);
		if (!enabled) app.db().newQuery('DELETE FROM {{_authOrigins}}').execute();
	},
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		users.authAlert.enabled = true;
		app.save(users);
	}
);
