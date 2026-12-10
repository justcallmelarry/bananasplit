type NavigatorLike = {
	userAgent: string;
	platform?: string;
	maxTouchPoints?: number;
	standalone?: boolean;
};

export type InstallEnvironment = { ios: boolean; standalone: boolean };

/**
 * iOS and iPadOS Safari never fire `beforeinstallprompt`, so the app can only show a hint there.
 * iPadOS 13+ reports itself as a Mac with a touch screen.
 */
export function detectInstallEnvironment(
	navigator: NavigatorLike,
	displayModeStandalone: boolean
): InstallEnvironment {
	const ios =
		/iPhone|iPad|iPod/.test(navigator.userAgent) ||
		(navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1);
	return { ios, standalone: displayModeStandalone || navigator.standalone === true };
}

/** How soon after one update-triggered reload another may follow before it counts as a loop. */
const RELOAD_LOOP_WINDOW_MS = 10_000;

/** Refuses a second automatic reload shortly after the first, so a broken update cannot loop. */
export function mayReloadForUpdate(lastReloadAt: number | null, now: number): boolean {
	return lastReloadAt === null || now - lastReloadAt > RELOAD_LOOP_WINDOW_MS;
}

/** `?nosw` unregisters the worker and clears its caches, for debugging a stuck install. */
export function wantsNoServiceWorker(search: string): boolean {
	return new URLSearchParams(search).has('nosw');
}
