import { expect, test } from '@playwright/test';
import { generateSecretKey, getPublicKey, nip19, type Event } from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

test('saves the account via preference and reflects it in the composer preview', async ({
	page,
	context
}) => {
	const secretKey = generateSecretKey();
	const pubkey = getPublicKey(secretKey);
	const login = nip19.nsecEncode(secretKey);
	const publishedEvents: Event[] = [];
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await context.routeWebSocket(e2eRelayUrl, (socket) => {
		socket.onMessage((message) => {
			const [type, value] = JSON.parse(message.toString());
			if (type === 'REQ') {
				socket.send(JSON.stringify(['EOSE', value]));
			} else if (type === 'EVENT') {
				publishedEvents.push(value);
				socket.send(JSON.stringify(['OK', value.id, true, '']));
			}
		});
	});
	await page.addInitScript(
		({ login, pubkey }) => {
			localStorage.setItem('nostter:login', login);
			const key = `nostter:preferences:${pubkey}`;
			if (localStorage.getItem(key) === null) {
				localStorage.setItem(key, JSON.stringify({ mediaUploader: { type: 'blossom' } }));
			}
		},
		{ login, pubkey }
	);
	await page.goto('/preferences');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	const checkbox = page.getByRole('checkbox', { name: 'Share app information (via)' });
	await expect(checkbox).toBeChecked();
	const device = page
		.locator('section.page-section')
		.filter({ has: page.getByRole('heading', { name: 'Device', exact: true }) });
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
	const savedPreferences = await page.evaluate((key) => {
		const stored = localStorage.getItem(`nostter:preferences:${key}`);
		return stored === null ? null : JSON.parse(stored);
	}, pubkey);
	expect(savedPreferences).toMatchObject({ via: false });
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

	const otherTab = await context.newPage();
	await otherTab.goto('/preferences');
	const otherCheckbox = otherTab.getByRole('checkbox', { name: 'Share app information (via)' });
	await expect(otherCheckbox).not.toBeChecked();
	await otherCheckbox.check();
	await expect(composer.locator('.preview')).toContainText('via nostter');
	await otherCheckbox.uncheck();
	await expect(composer.locator('.preview')).not.toContainText('via nostter');

	await otherCheckbox.check();
	const idleTab = await context.newPage();
	await idleTab.goto('/public');
	const postButton = idleTab
		.getByRole('banner')
		.getByRole('button', { name: 'Post', exact: true });
	await expect(postButton).toBeVisible();
	await otherCheckbox.uncheck();
	await postButton.click();
	const idleComposer = idleTab.locator('.note-composer');
	await idleComposer.locator('textarea').fill('preview');
	await expect(idleComposer.locator('.preview')).not.toContainText('via nostter');
	await idleComposer.getByRole('button', { name: 'Post', exact: true }).click();
	await expect
		.poll(() => publishedEvents.some((event) => event.content === 'preview'))
		.toBe(true);
	const posted = publishedEvents.find((event) => event.content === 'preview');
	expect(posted?.tags.filter(([name]) => name === 'client')).toEqual([]);
});
