import { baseURL, superuser } from './env.js';

// Auth endpoints are rate limited per IP and the suite signs in far more often than a person
// would, so the limiter is switched off for this throwaway server.
export default async function globalSetup() {
	let token = '';
	for (let attempt = 0; attempt < 30 && !token; attempt++) {
		const response = await fetch(`${baseURL}/api/collections/_superusers/auth-with-password`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ identity: superuser.email, password: superuser.password })
		}).catch(() => null);
		if (response?.ok) token = ((await response.json()) as { token: string }).token;
		else await new Promise((resolve) => setTimeout(resolve, 1000));
	}
	if (!token) throw new Error(`Cannot sign in as the e2e superuser at ${baseURL}`);

	const response = await fetch(`${baseURL}/api/settings`, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json', authorization: token },
		body: JSON.stringify({ rateLimits: { enabled: false } })
	});
	if (!response.ok) throw new Error(`Cannot disable rate limits: ${response.status}`);
}
