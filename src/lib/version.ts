import { REPOSITORY_URL } from '#lib/landing/content.js';

/** `package.json`'s version, which `scripts/release.sh` bumps and tags as `v<version>`. */
export const APP_VERSION: string = __APP_VERSION__;

export function releaseNotesUrl(version: string): string {
	return `${REPOSITORY_URL}/releases/tag/v${version}`;
}
