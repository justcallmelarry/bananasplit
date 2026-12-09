/// <reference types="node" />
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
	export interface ProvidedContext {
		pocketbaseBin: string;
	}
}

export default function setup(project: TestProject) {
	const script = fileURLToPath(new URL('../../scripts/pocketbase-bin.sh', import.meta.url));
	const bin = execFileSync(script, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
	project.provide('pocketbaseBin', bin.trim());
}
