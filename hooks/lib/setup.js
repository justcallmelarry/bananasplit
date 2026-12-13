/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// PocketBase keeps a temporary superuser with this address while it waits for the real first one
// to be created through the installer link in its log.
const INSTALLER_EMAIL = '__pbinstaller@example.com';

/** True until somebody has created the first superuser, by installer link, env vars or CLI. */
function setupPending(app) {
	return (
		app.countRecords(
			'_superusers',
			$dbx.exp('email != {:installer}', { installer: INSTALLER_EMAIL })
		) === 0
	);
}

module.exports = { setupPending };
