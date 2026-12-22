import { expect, test } from '@playwright/test';
import { finalizeEvent, getPublicKey, nip19, Relay, verifyEvent } from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

test('keeps edits private until saving and preserves metadata and tags', async ({
	page,
	context
}) => {
	const key = new Uint8Array(32).fill(77);
	const pubkey = getPublicKey(key);
	const original = {
		name: 'original',
		display_name: 'Original',
		picture: 'https://example.com/avatar.png',
		custom: { nested: ['preserved'] }
	};
	const tags = [['client', 'profile-test']];
	const relay = await Relay.connect(e2eRelayUrl);
	try {
		await relay.publish(
			finalizeEvent(
				{
					kind: 0,
					created_at: Math.floor(Date.now() / 1000) - 10,
					tags,
					content: JSON.stringify(original)
				},
				key
			)
		);
		await context.routeWebSocket('wss://**', (socket) => socket.close());
		await page.addInitScript(
			(login) => localStorage.setItem('nostter:login', login),
			nip19.nsecEncode(key)
		);
		await page.goto('/profile');
		const consent = page.getByRole('button', { name: 'OK', exact: true });
		await consent.click();
		const name = page.locator('#name');
		await expect(name).toHaveValue('original');
		await name.fill('unsaved');
		await page.getByRole('navigation').getByRole('link', { name: 'Home', exact: true }).click();
		await expect(page).toHaveURL('/home');
		await page.goBack();
		await expect(page).toHaveURL('/profile');
		await expect(name).toHaveValue('original');

		await name.fill('saved');
		await page.locator('form.page-section input[type=submit]').click();
		await expect(page).toHaveURL(`/${nip19.npubEncode(pubkey)}`);
		const saved = await new Promise<import('nostr-tools').Event>((resolve, reject) => {
			const sub = relay.subscribe([{ kinds: [0], authors: [pubkey], limit: 1 }], {
				onevent(event) {
					sub.close();
					resolve(event);
				},
				oneose() {
					reject(new Error('Saved profile was not found'));
				}
			});
		});
		expect(JSON.parse(saved.content)).toEqual({ ...original, name: 'saved' });
		expect(saved.tags).toEqual(tags);
		expect(saved.pubkey).toBe(pubkey);
		expect(verifyEvent(saved)).toBe(true);
		await page.goBack();
		await expect(name).toHaveValue('saved');
	} finally {
		relay.close();
	}
});
