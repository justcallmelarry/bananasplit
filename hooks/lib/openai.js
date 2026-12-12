/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// The one place the server talks to an OpenAI-compatible provider (bananasplit#43). Any endpoint
// that supports chat completions with a strict JSON schema works through OPENAI_BASE_URL.

const { getEnv } = require(`${__hooks}/lib/env.js`);

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_TIMEOUT_SECONDS = 60;

function apiKey() {
	return getEnv('OPENAI_API_KEY');
}

function baseUrl() {
	return (getEnv('OPENAI_BASE_URL') || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

/**
 * Asks for one chat completion whose answer must match `schema`. `content` is the user message:
 * a string, or the array of parts (text and `image_url`) for a vision model.
 *
 * Returns `{ data }` with the parsed answer, or `{ failure }`: `upstream` when the provider could
 * not be reached or refused (an error status, no choices), `malformed` when it answered with
 * something that is not JSON. Whether the JSON is the right shape is for the caller to check.
 */
function chatJson({ model, system, content, schemaName, schema, timeoutSeconds }) {
	let response;
	try {
		response = $http.send({
			url: `${baseUrl()}/chat/completions`,
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey()}` },
			timeout: timeoutSeconds || DEFAULT_TIMEOUT_SECONDS,
			body: JSON.stringify({
				model,
				messages: [
					{ role: 'system', content: system },
					{ role: 'user', content }
				],
				response_format: {
					type: 'json_schema',
					json_schema: { name: schemaName, strict: true, schema }
				}
			})
		});
	} catch (_) {
		return { failure: 'upstream' };
	}
	if (response.statusCode !== 200) return { failure: 'upstream' };

	const message = response.json && response.json.choices && response.json.choices[0];
	const text = message && message.message && message.message.content;
	if (typeof text !== 'string') return { failure: 'upstream' };
	try {
		return { data: JSON.parse(text) };
	} catch (_) {
		return { failure: 'malformed' };
	}
}

module.exports = { apiKey, baseUrl, chatJson };
