import { expect, test } from '@playwright/test';
import { finalizeEvent, generateSecretKey, getPublicKey, kinds, nip19, Relay } from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

test('can reach and submit the Zap button with help open in a short viewport', async ({ page }) => {
	const signer = generateSecretKey();
	const recipient = generateSecretKey();
	const pubkey = getPublicKey(recipient);
	const relay = await Relay.connect(e2eRelayUrl);
	try {
		await relay.publish(
			finalizeEvent(
				{
					kind: kinds.Metadata,
					created_at: Math.floor(Date.now() / 1000),
					tags: [],
					content: JSON.stringify({ name: 'Zap test', lud16: 'test@example.com' })
				},
				recipient
			)
		);
	} finally {
		relay.close();
	}

	await page.route('https://example.com/.well-known/lnurlp/test', (route) =>
		route.fulfill({
			json: {
				allowsNostr: true,
				nostrPubkey: pubkey,
				callback: 'https://example.com/invoice'
			},
			headers: { 'access-control-allow-origin': '*' }
		})
	);
	await page.route('https://example.com/invoice**', (route) =>
		route.fulfill({
			json: { pr: 'test-invoice' },
			headers: { 'access-control-allow-origin': '*' }
		})
	);
	await page.goto('/');
	await page.getByRole('button', { name: 'Login', exact: true }).click();
	const login = page.getByRole('dialog');
	await login.getByPlaceholder('npub or nsec').fill(nip19.nsecEncode(signer));
	await login.getByRole('button', { name: 'Login with key' }).click();
	await expect(
		page.getByRole('banner').getByRole('button', { name: 'Post', exact: true })
	).toBeVisible();
	await page.goto(`/${nip19.npubEncode(pubkey)}`);
	const zapButton = page.locator('.user-info .zap > button');
	await expect(zapButton).toBeEnabled();
	await zapButton.click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: 'Show or hide Zap information' }).click();
	await page.setViewportSize({ width: 1280, height: 400 });
	await page.mouse.move(640, 200);
	await page.mouse.wheel(0, 1200);
	const send = dialog.getByRole('button', { name: 'Zap', exact: true });
	await expect
		.poll(() =>
			send.evaluate((button) => {
				const rect = button.getBoundingClientRect();
				const x = rect.left + rect.width / 2;
				const y = rect.top + rect.height / 2;
				return y >= 0 && y < innerHeight && document.elementFromPoint(x, y) === button;
			})
		)
		.toBe(true);
	const rect = await send.boundingBox();
	if (!rect) {
		throw new Error('Zap button has no bounding box');
	}
	await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
	await expect(dialog.locator('.lnbc .text')).toHaveText('test-invoice');
});
