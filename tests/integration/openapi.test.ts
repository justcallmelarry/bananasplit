/// <reference types="node" />
import SwaggerParser from '@apidevtools/swagger-parser';
import Ajv2020 from 'ajv/dist/2020.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { addGuest, createGroup } from './fixtures.js';
import { createUser, pbUrl, USER_PASSWORD } from './harness.js';

/**
 * docs/openapi.yaml is the contract for integrations (bananasplit#65). This runs every example in
 * it against a real server, in the order the spec lists, and checks each answer against the
 * schema the spec gives for that status, so the document cannot drift from the code.
 */

const file = fileURLToPath(new URL('../../docs/openapi.yaml', import.meta.url));
type Json = Record<string, any>;
const raw = parse(readFileSync(file, 'utf8')) as Json;

type Step = { example: string; status: number };
const sequence: Step[] = raw['x-contract-sequence'];
const METHODS = ['get', 'put', 'post', 'delete'];

function operations(spec: Json) {
	const found: { path: string; method: string; operation: Json; shared: Json[] }[] = [];
	for (const [path, item] of Object.entries<Json>(spec.paths)) {
		for (const method of METHODS) {
			if (item[method]) {
				found.push({ path, method, operation: item[method], shared: item.parameters ?? [] });
			}
		}
	}
	return found;
}

describe('docs/openapi.yaml', () => {
	it('is a valid OpenAPI 3.1 document', async () => {
		const api = await SwaggerParser.validate(file);
		expect((api as { openapi?: string }).openapi).toBe('3.1.0');
	});

	it('has an executed example for every operation, and runs every example it has', () => {
		const names = new Map<string, Set<string>>();
		for (const { operation } of operations(raw)) {
			const own = new Set<string>();
			for (const example of Object.keys(
				operation.requestBody?.content?.['application/json']?.examples ?? {}
			)) {
				own.add(example);
			}
			names.set(operation.operationId, own);
		}
		const listed = new Set(sequence.map((step) => step.example));
		for (const [operationId, own] of names) {
			expect(
				sequence.some((step) => step.example.startsWith(`${operationId}/`)),
				`${operationId} is not in x-contract-sequence`
			).toBe(true);
			for (const example of own) {
				expect(listed, `${operationId}/${example} is not in x-contract-sequence`).toContain(
					`${operationId}/${example}`
				);
			}
		}
	});

	it('answers every example as documented', async () => {
		const spec = (await SwaggerParser.dereference(file)) as Json;
		const ops = new Map(operations(spec).map((o) => [o.operation.operationId as string, o]));
		const ajv = new Ajv2020({ strict: false, allErrors: true });

		const user = await createUser(undefined, { name: 'Anna' });
		const { group, participantOf } = await createGroup(user, [], { name: 'Trip' });
		await addGuest(group, 'Bob');
		await addGuest(group, 'Cleo');
		expect(participantOf[user.user.id]).toBeTruthy();

		const literals = new Map([
			['importer@example.com', user.user.email as string],
			['correct-horse-battery', USER_PASSWORD]
		]);
		const substitute = (value: unknown): unknown =>
			typeof value === 'string'
				? (literals.get(value) ?? value)
				: Array.isArray(value)
					? value.map(substitute)
					: value && typeof value === 'object'
						? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substitute(v)]))
						: value;

		let token = '';
		let expenseId = '';
		for (const step of sequence) {
			const [operationId, exampleName] = step.example.split('/');
			const { path, method, operation, shared } = ops.get(operationId)!;
			const parameters = [...shared, ...(operation.parameters ?? [])];

			let url = path;
			const query = new URLSearchParams();
			for (const parameter of parameters) {
				const value =
					parameter.name === 'groupId'
						? group.id
						: parameter.name === 'expenseId'
							? expenseId
							: parameter.examples?.[exampleName]?.value;
				if (value === undefined) continue;
				if (parameter.in === 'path') {
					url = url.replace(`{${parameter.name}}`, encodeURIComponent(String(value)));
				} else if (parameter.in === 'query') query.set(parameter.name, String(value));
			}
			const requestExample =
				operation.requestBody?.content?.['application/json']?.examples?.[exampleName];

			const response = await fetch(`${pbUrl()}${url}${query.size ? `?${query}` : ''}`, {
				method: method.toUpperCase(),
				headers: {
					'content-type': 'application/json',
					...(token && operation.security?.length !== 0 ? { authorization: token } : {})
				},
				body: requestExample ? JSON.stringify(substitute(requestExample.value)) : undefined
			});
			const text = await response.text();
			const body = text ? JSON.parse(text) : undefined;
			const label = `${step.example} -> ${response.status} ${text.slice(0, 300)}`;

			expect(response.status, label).toBe(step.status);
			const documented = operation.responses?.[String(response.status)];
			expect(documented, `${step.example}: ${response.status} is not documented`).toBeTruthy();
			const schema = documented.content?.['application/json']?.schema;
			if (schema && body !== undefined) {
				const validate = ajv.compile(schema);
				expect(validate(body), `${label}\n${ajv.errorsText(validate.errors)}`).toBe(true);
			} else if (!schema) {
				expect(text, label).toBe('');
			}

			if (operationId === 'authWithPassword' || operationId === 'authRefresh') token = body.token;
			if (body?.expense?.id) expenseId = body.expense.id;
			else if (body?.id && operationId !== 'getMe') expenseId = body.id;
		}
	});
});
