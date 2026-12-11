/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Receipt photos on expenses (bananasplit#41). The collection's own rules decide who may upload
// and delete; these hooks add the deployment's switch and cap, and clean up abandoned uploads.

onRecordCreateRequest((e) => {
	const { checkUpload } = require(`${__hooks}/lib/documents.js`);
	if (!e.hasSuperuserAuth()) checkUpload(e.app, e.record);
	e.next();
}, 'expense_documents');

cronAdd('pruneOrphanDocuments', '43 * * * *', () => {
	const { pruneOrphanDocuments } = require(`${__hooks}/lib/documents.js`);
	pruneOrphanDocuments($app);
});
