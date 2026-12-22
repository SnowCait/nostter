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
					if (JSON.parse(event.content).name === 'saved') {
						resolve(event);
						sub.close();
					}
				},
				onclose(reason) {
					reject(new Error(`Profile subscription closed: ${reason}`));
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

test('restores a locally saved profile after reload without a relay acknowledgement', async ({
	page,
	context
}) => {
	const key = new Uint8Array(32).fill(78);
	const pubkey = getPublicKey(key);
	const relay = await Relay.connect(e2eRelayUrl);
	const original = { name: 'before', custom: { nested: ['kept'] } };
	let sent = false;

	try {
		await relay.publish(
			finalizeEvent(
				{
					kind: 0,
					created_at: Math.floor(Date.now() / 1000) - 10,
					tags: [['client', 'local-profile-test']],
					content: JSON.stringify(original)
				},
				key
			)
		);

		await context.routeWebSocket('wss://**', (socket) => socket.close());
		await context.routeWebSocket(e2eRelayUrl, (socket) => {
			const server = socket.connectToServer();
			socket.onMessage((message) => {
				const parsed = JSON.parse(message.toString());
				if (parsed[0] === 'EVENT' && parsed[1].kind === 0) {
					sent = true;
					return;
				}
				server.send(message);
			});
			server.onMessage((message) => socket.send(message));
		});
		await page.addInitScript(
			(login) => localStorage.setItem('nostter:login', login),
			nip19.nsecEncode(key)
		);
		await page.goto('/profile');
		await page.getByRole('button', { name: 'OK', exact: true }).click();
		await expect(page.locator('#name')).toHaveValue('before');
		await page.locator('#name').fill('locally saved');
		await page.locator('form.page-section input[type=submit]').click();
		await expect(page).toHaveURL(`/${nip19.npubEncode(pubkey)}`);
		await expect.poll(() => sent).toBe(true);

		await page.goto('/profile');
		await expect(page.locator('#name')).toHaveValue('locally saved');
		await page.reload();
		await expect(page.locator('#name')).toHaveValue('locally saved');
	} finally {
		relay.close();
	}
});

test('sends and navigates when the account cache write fails', async ({ page, context }) => {
	const key = new Uint8Array(32).fill(79);
	const pubkey = getPublicKey(key);
	const relay = await Relay.connect(e2eRelayUrl);
	try {
		await relay.publish(
			finalizeEvent(
				{
					kind: 0,
					created_at: Math.floor(Date.now() / 1000) - 10,
					tags: [],
					content: JSON.stringify({ name: 'before failure' })
				},
				key
			)
		);
		await context.routeWebSocket('wss://**', (socket) => socket.close());
		await page.addInitScript(
			(login) => localStorage.setItem('nostter:login', login),
			nip19.nsecEncode(key)
		);
		await page.addInitScript(() => {
			const transaction = IDBDatabase.prototype.transaction;
			IDBDatabase.prototype.transaction = function (storeNames, mode, options) {
				if (
					this.name === 'cache' &&
					mode === 'readwrite' &&
					Array.from(typeof storeNames === 'string' ? [storeNames] : storeNames).includes(
						'accountAddressableEvents'
					) &&
					sessionStorage.getItem('profile-test-fail-cache') === 'true'
				) {
					sessionStorage.setItem('profile-test-cache-failed', 'true');
					throw new Error('Account cache write failed');
				}
				return transaction.call(this, storeNames, mode, options);
			};
		});
		await page.goto('/profile');
		await page.getByRole('button', { name: 'OK', exact: true }).click();
		await expect(page.locator('#name')).toHaveValue('before failure');
		await page.evaluate(() => sessionStorage.setItem('profile-test-fail-cache', 'true'));
		const published = new Promise<import('nostr-tools').Event>((resolve, reject) => {
			const sub = relay.subscribe([{ kinds: [0], authors: [pubkey] }], {
				onevent(event) {
					if (JSON.parse(event.content).name === 'after failure') {
						resolve(event);
						sub.close();
					}
				},
				onclose(reason) {
					reject(new Error(`Profile subscription closed: ${reason}`));
				}
			});
		});
		await page.locator('#name').fill('after failure');
		await page.locator('form.page-section input[type=submit]').click();
		await expect(page).toHaveURL(`/${nip19.npubEncode(pubkey)}`);
		await expect
			.poll(() => page.evaluate(() => sessionStorage.getItem('profile-test-cache-failed')))
			.toBe('true');
		await expect(published).resolves.toMatchObject({ pubkey });
	} finally {
		relay.close();
	}
});
