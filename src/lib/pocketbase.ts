import PocketBase from 'pocketbase';

export const pb = new PocketBase(window.location.origin);

// By default the SDK clears the stored session on any 401, which signs the user out and deletes
// their offline mirror. `auth` decides what a rejection means (see `Auth.refresh`).
pb.autoClearAuthStore(false);
