import { expect, test } from '@playwright/test';
import { generateSecretKey, nip19 } from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

test('saves the account via preference and reflects it in the composer preview', async ({
	page,
	context
}) => {
	const login = nip19.nsecEncode(generateSecretKey());
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await context.routeWebSocket(e2eRelayUrl, (socket) => {
		socket.onMessage((message) => {
			const [type, id] = JSON.parse(message.toString());
			if (type === 'REQ') {
				socket.send(JSON.stringify(['EOSE', id]));
			}
		});
	});
	await page.addInitScript((key) => localStorage.setItem('nostter:login', key), login);
	await page.goto('/preferences');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	const checkbox = page.getByRole('checkbox', { name: 'Share app information (via)' });
	await expect(checkbox).toBeChecked();
	const device = page
		.locator('section.page-section')
		.filter({ has: page.getByRole('heading', { name: 'Device', exact: true }) });
	await expect(
		device.getByRole('checkbox', { name: 'Share app information (via)' })
	).toBeVisible();
	const imageSizeSetting = device.getByLabel('Image size reduction').locator('xpath=..');
	await expect(
		imageSizeSetting
			.locator('xpath=following-sibling::div[1]')
			.getByRole('checkbox', { name: 'Share app information (via)' })
	).toBeVisible();
	const description = page.getByText(
		'Include information about the app used to publish posts, reactions, and other activity.'
	);
	await expect(description).toBeHidden();
	const help = device.getByRole('button', { name: 'About sharing app information' });
	await help.click();
	await expect(description).toBeVisible();
	await expect(checkbox).toBeChecked();
	await help.click();
	await expect(description).toBeHidden();
	await expect(checkbox).toBeChecked();
	await page.getByRole('banner').getByRole('button', { name: 'Post', exact: true }).click();
	const composer = page.locator('.note-composer');
	await composer.locator('textarea').fill('preview');
	await expect(composer.locator('.preview')).toContainText('via nostter');
	await composer.locator('textarea').fill('');
	await page.getByRole('button', { name: 'Close (Esc)' }).click();
	await checkbox.uncheck();
	await help.click();
	await expect(description).toBeVisible();
	await expect(checkbox).not.toBeChecked();
	await help.click();
	await expect(description).toBeHidden();
	await expect(checkbox).not.toBeChecked();
	await page.reload();
	await expect(checkbox).not.toBeChecked();
	await page.getByRole('banner').getByRole('button', { name: 'Post', exact: true }).click();
	await composer.locator('textarea').fill('preview');
	await expect(composer.locator('.preview')).not.toContainText('via nostter');
});
