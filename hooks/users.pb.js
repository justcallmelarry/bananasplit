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
	// Co-members never see each other's user records, but keep emails private regardless.
	e.record.setEmailVisibility(false);
	e.next();
}, 'users');
