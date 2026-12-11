// Checks that docs/openapi.yaml is a valid OpenAPI 3.1 document (references resolve, structure
// is legal). The contract test (tests/integration/openapi.test.ts) checks it against a server.
import SwaggerParser from '@apidevtools/swagger-parser';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(new URL('../docs/openapi.yaml', import.meta.url));

try {
	const api = await SwaggerParser.validate(file);
	console.log(`openapi ok: ${Object.keys(api.paths).length} paths`);
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exit(1);
}
