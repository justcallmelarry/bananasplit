/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Imports a group from a Spliit JSON export (bananasplit#45). Logic: lib/spliit-import.js.
routerAdd(
	'POST',
	'/api/bananasplit/groups/import',
	(e) => {
		const { handleImport } = require(`${__hooks}/lib/spliit-import.js`);
		return handleImport(e);
	},
	$apis.requireAuth('users')
);
