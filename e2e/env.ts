export const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8190';
export const mailApi = `http://127.0.0.1:${process.env.E2E_MAIL_API_PORT ?? '2526'}`;
export const superuser = {
	email: process.env.E2E_SUPERUSER_EMAIL ?? 'e2e-root@example.test',
	password: process.env.E2E_SUPERUSER_PASSWORD ?? 'e2e-root-password-1'
};
export const PASSWORD = 'e2e-password-123';
