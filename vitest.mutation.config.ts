import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		include: [
			'src/lib/splits/test/*.test.ts',
			'src/lib/shares.test.ts',
			'src/lib/balances.test.ts'
		],
		environment: 'node'
	}
});
