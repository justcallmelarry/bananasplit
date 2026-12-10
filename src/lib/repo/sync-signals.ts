/** What the stores ask of the app while they sync, and what they tell it. */
export type SyncSignals = {
	/**
	 * Whether the session may talk to the server. A session the server refused (or whose token
	 * expired) gets a 401 from every route, so syncing it only produces errors.
	 */
	canSync(): boolean;
	/** The server looks reachable. Optional: without it the runner just tries. */
	online?(): boolean;
	/** A request did or did not get an answer from the server. */
	reachable(ok: boolean): void;
	/** The server answered 401: the session needs a new sign-in. */
	authRejected(): void;
};

export const NO_SIGNALS: SyncSignals = {
	canSync: () => true,
	reachable: () => {},
	authRejected: () => {}
};
