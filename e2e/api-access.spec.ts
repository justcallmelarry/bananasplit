import { createGroup, createUser } from './api.js';
import { expect, test } from './fixtures.js';
import { openSettings } from './pages.js';

test.describe('API access', () => {
	test('group settings show the address, the group id and a ready example', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const page = await as(owner);
		await openSettings(page, group);

		const section = page.getByTestId('api-access');
		await expect(section.getByLabel('Group ID')).toHaveValue(group.id);
		await expect(section.getByLabel('Address')).toHaveValue(new URL(page.url()).origin);
		const example = section.locator('pre');
		await expect(example).toContainText(`/api/bananasplit/groups/${group.id}/expenses`);
		await expect(example).toContainText('YOUR_PASSWORD');
		await expect(example).toContainText('"paidBy":"Pat"');
		await expect(example).toContainText(owner.name);
		await expect(section.getByRole('link', { name: 'API documentation' })).toHaveAttribute(
			'href',
			/docs\/api\.md$/
		);
	});
});
