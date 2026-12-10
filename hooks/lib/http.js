/// <reference path="../../pocketbase/pb_data/types.d.ts" />

/**
 * A 400 whose data maps field paths (`participants.2.name`) to PocketBase field errors with the
 * i18n key as code, the shape the client reads with `pbFieldCodes()`.
 */
function fieldErrors(errors) {
	const data = {};
	for (const path in errors) data[path] = new ValidationError(errors[path], errors[path]);
	return new BadRequestError('Check the highlighted fields.', data);
}

/** Unverified accounts can sign in but see and change nothing (ARCHITECTURE.md, Access rules). */
function requireVerified(e) {
	if (!e.auth || !e.auth.verified()) throw new ForbiddenError('Verify your email address first.');
}

/** The request body as plain JS values rather than wrapped Go maps and slices. */
function jsonBody(e) {
	return JSON.parse(JSON.stringify(e.requestInfo().body || {}));
}

/**
 * Runs `fn(txApp)` in a transaction and returns its result. Anything `fn` throws rolls the whole
 * transaction back and is rethrown as is: thrown straight out of `runInTransaction`, an
 * `ApiError` reaches the client as a generic 400 instead of its own status and data.
 */
function transaction(app, fn) {
	let failure = null;
	let result;
	try {
		app.runInTransaction((txApp) => {
			try {
				result = fn(txApp);
			} catch (err) {
				failure = err;
				throw err;
			}
		});
	} catch (err) {
		throw failure || err;
	}
	return result;
}

module.exports = { fieldErrors, jsonBody, requireVerified, transaction };
