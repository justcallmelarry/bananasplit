/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Model hook rather than a request hook so that groups created by custom routes get it too.
onRecordCreate((e) => {
	if (!String(e.record.get('currency') || '').trim()) {
		e.record.set('currency', '$');
	}
	e.next();
}, 'groups');
