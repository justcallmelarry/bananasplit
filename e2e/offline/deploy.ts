import { execFileSync } from 'node:child_process';

const compose = ['compose', '-f', 'compose.e2e.yaml'];

const inContainer = (script: string) =>
	execFileSync('docker', [...compose, 'exec', '-T', 'app', 'sh', '-s'], { input: script });

/** True when the app under test is the compose stack, whose served files this module can swap. */
export function canDeploy() {
	try {
		return (
			execFileSync('docker', [...compose, 'ps', '-q', 'app'])
				.toString()
				.trim() !== ''
		);
	} catch {
		return false;
	}
}

export const SHELL_MARKER = 'shell-marker';
export const NEW_VERSION = '9999999999999';

/**
 * Serves a "new build": the service worker gets a new version and the app shell a marker, which is
 * all a release changes from the worker's point of view. Returns a function that puts the original
 * files back; call it even when the test fails.
 */
export function deployNewShell() {
	inContainer(`
set -e
cd /pb/pb_public
cp service-worker.js /tmp/service-worker.orig
cp index.html /tmp/index.orig
sed -i "s/version:\\\`[0-9]*\\\`/version:\\\`${NEW_VERSION}\\\`/" service-worker.js
sed -i 's#</head>#<meta name="${SHELL_MARKER}" content="new"></head>#' index.html
`);
	return () =>
		void inContainer(`
set -e
cd /pb/pb_public
cp /tmp/service-worker.orig service-worker.js
cp /tmp/index.orig index.html
`);
}
