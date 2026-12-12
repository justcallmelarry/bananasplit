export const LIVE_NOTICES_KEY = 'bananasplit:live-notices';

function load(): boolean {
	try {
		return localStorage.getItem(LIVE_NOTICES_KEY) !== '0';
	} catch {
		return true;
	}
}

/**
 * Whether a notice pops up when somebody else changes the group on screen (bananasplit#44). A
 * choice of this device, kept in localStorage; on until turned off.
 */
class LiveNotices {
	enabled = $state(typeof localStorage === 'undefined' ? true : load());

	set(enabled: boolean) {
		this.enabled = enabled;
		try {
			localStorage.setItem(LIVE_NOTICES_KEY, enabled ? '1' : '0');
		} catch {
			// private mode or a full disk: the choice then lasts until the page closes
		}
	}
}

export const liveNotices = new LiveNotices();
