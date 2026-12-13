/// <reference path="../pocketbase/pb_data/types.d.ts" />

onRecordCreateRequest((e) => {
	const name = String(e.record.get('name') || '').trim();
	if (!name) {
		const local = String(e.record.email() || '').split('@')[0];
		e.record.set('name', local.slice(0, 50));
	}
	if (!e.record.get('currency_display')) {
		e.record.set('currency_display', 'symbol');
	}
	// New accounts write dates as YYYY-MM-DD; empty (regional) stays a choice in the settings, and
	// accounts from before keep what they had.
	for (const field of ['date_short', 'date_long']) {
		if (!e.record.get(field)) e.record.set(field, 'iso');
	}
	// Co-members never see each other's user records, but keep emails private regardless.
	e.record.setEmailVisibility(false);
	e.next();
}, 'users');

// With verification off, every rule that checks `verified` just works: the account starts
// verified. Done after the save, because validation refuses a client-created record that already
// says `verified`.
onRecordAfterCreateSuccess((e) => {
	const { emailVerificationRequired } = require(`${__hooks}/lib/env.js`);

	if (emailVerificationRequired() || e.record.verified()) {
		e.next();
		return;
	}
	e.app
		.db()
		.newQuery('UPDATE users SET verified = 1 WHERE id = {:id}')
		.bind({ id: e.record.id })
		.execute();
	e.record.setVerified(true);
	e.next();
}, 'users');

// Turning verification off must not strand accounts that signed up while it was on. Accounts stay
// verified when it is turned on again. A first start has no users table yet, and no accounts.
onBootstrap((e) => {
	e.next();

	const { emailVerificationRequired } = require(`${__hooks}/lib/env.js`);
	if (emailVerificationRequired()) return;
	try {
		e.app.db().newQuery('UPDATE users SET verified = 1 WHERE verified = 0').execute();
	} catch (_) {
		// no users table yet
	}
});
