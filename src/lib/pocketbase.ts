import PocketBase from 'pocketbase';

// The prerendered landing page imports this module at build time, where there is no `window`; it
// never talks to the server there.
export const pb = new PocketBase(typeof window === 'undefined' ? '' : window.location.origin);

// By default the SDK clears the stored session on any 401, which signs the user out and deletes
// their offline mirror. `auth` decides what a rejection means (see `Auth.refresh`).
pb.autoClearAuthStore(false);
