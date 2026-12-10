/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Integrity check (bananasplit#59): reports expenses whose owed amounts do not add up, rows that
// point outside their group, and groups whose balances do not sum to zero. Reports only.

routerAdd(
	'GET',
	'/api/bananasplit/admin/integrity',
	(e) => {
		const { runIntegrityCheck } = require(`${__hooks}/lib/integrity.js`);
		return e.json(200, runIntegrityCheck(e.app));
	},
	$apis.requireSuperuserAuth()
);

cronAdd('integrityCheck', '41 3 * * *', () => {
	const { runIntegrityCheck } = require(`${__hooks}/lib/integrity.js`);
	runIntegrityCheck($app);
});
