import { expect, test } from '@playwright/test';
import {
	finalizeEvent,
	generateSecretKey,
	getPublicKey,
	nip19,
	Relay,
	verifyEvent
} from 'nostr-tools';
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
	const tags = [
		['client', 'profile-test'],
		['t', 'profile']
	];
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
		const bot = page.locator('#bot');
		await expect(name).toHaveValue('original');
		await expect(bot).not.toBeChecked();
		await expect(page.getByText('Profile updated', { exact: true })).toHaveCount(0);
		await name.fill('unsaved');
		await page.getByRole('navigation').getByRole('link', { name: 'Home', exact: true }).click();
		await expect(page).toHaveURL('/home');
		await page.goBack();
		await expect(page).toHaveURL('/profile');
		await expect(name).toHaveValue('original');

		await name.fill('saved');
		await bot.check();
		await page.locator('form.page-section input[type=submit]').click();
		await expect(page).toHaveURL(`/${nip19.npubEncode(pubkey)}`);
		await expect(page.getByText('Profile updated', { exact: true })).toHaveCount(0);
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
		expect(JSON.parse(saved.content)).toEqual({ ...original, name: 'saved', bot: true });
		expect(saved.tags).toEqual([
			['t', 'profile'],
			['client', 'nostter', expect.any(String), 'wss://yabu.me/']
		]);
		expect(saved.pubkey).toBe(pubkey);
		expect(verifyEvent(saved)).toBe(true);
		await page.goBack();
		await expect(name).toHaveValue('saved');
	} finally {
		relay.close();
	}
});

test('loads the profile from followee cache when the account cache is partial', async ({
	page,
	context
}) => {
	const key = new Uint8Array(32).fill(83);
	const pubkey = getPublicKey(key);
	const metadata = finalizeEvent(
		{
			kind: 0,
			created_at: Math.floor(Date.now() / 1000),
			tags: [],
			content: JSON.stringify({ name: 'cached-profile', display_name: 'Cached Profile' })
		},
		key
	);
	const readMarker = finalizeEvent(
		{
			kind: 30078,
			created_at: Math.floor(Date.now() / 1000),
			tags: [['d', 'nostter-read']],
			content: ''
		},
		key
	);
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await page.addInitScript(
		(login) => localStorage.setItem('nostter:login', login),
		nip19.nsecEncode(key)
	);
	await page.goto('/home');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await expect(page.getByRole('banner')).toBeVisible();
	await page.evaluate(
		({ pubkey, metadata, readMarker }) =>
			new Promise<void>((resolve, reject) => {
				const request = indexedDB.open('cache');
				request.onerror = () => reject(request.error);
				request.onsuccess = () => {
					const db = request.result;
					try {
						const transaction = db.transaction(
							['events', 'accountAddressableEvents', 'followeeReplaceableEvents'],
							'readwrite'
						);
						transaction.objectStore('events').clear();
						const accountCache = transaction.objectStore('accountAddressableEvents');
						accountCache.clear();
						accountCache.put({
							pubkey,
							kind: 30078,
							identifier: 'nostter-read',
							event: readMarker
						});
						transaction.objectStore('followeeReplaceableEvents').put(metadata);
						transaction.oncomplete = () => {
							db.close();
							resolve();
						};
						transaction.onerror = () => reject(transaction.error);
					} catch (error) {
						db.close();
						reject(error);
					}
				};
			}),
		{ pubkey, metadata, readMarker }
	);

	await page.reload();
	await page.getByRole('navigation').getByRole('link', { name: 'Profile', exact: true }).click();
	await page.getByRole('link', { name: 'Edit profile' }).click();
	await expect(page.locator('#name')).toHaveValue('cached-profile');
	await expect(page.locator('#display-name')).toHaveValue('Cached Profile');
	await expect(page.getByRole('alert')).toHaveCount(0);
});

test('shows, copies, and replaces invalid profile content while preserving event tags', async ({
	page,
	context
}) => {
	const key = generateSecretKey();
	const pubkey = getPublicKey(key);
	const timestamp = Math.floor(Date.now() / 1000) - 30;
	const invalidContent = '{this profile data is not JSON';
	const tags = [
		['client', 'invalid-profile'],
		['t', 'profile']
	];
	const relay = await Relay.connect(e2eRelayUrl);
	try {
		await relay.publish(
			finalizeEvent(
				{
					kind: 0,
					created_at: timestamp,
					tags: [['client', 'older-valid']],
					content: JSON.stringify({ name: 'older profile' })
				},
				key
			)
		);
		await relay.publish(
			finalizeEvent(
				{
					kind: 0,
					created_at: timestamp + 1,
					tags,
					content: invalidContent
				},
				key
			)
		);
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await context.routeWebSocket('wss://**', (socket) => socket.close());
		await page.addInitScript(
			(login) => localStorage.setItem('nostter:login', login),
			nip19.nsecEncode(key)
		);
		await page.goto('/profile');
		await page.getByRole('button', { name: 'OK', exact: true }).click();
		await expect(page.getByRole('alert')).toContainText('The profile data is invalid.');
		await expect(page.locator('#name')).toHaveValue('');
		const details = page.locator('.invalid-profile details');
		await expect(details.locator('pre')).toBeHidden();
		await details.locator('summary').click();
		await expect(details.locator('pre')).toHaveText(invalidContent);
		await details.getByRole('button', { name: 'Copy original content' }).click();
		await expect
			.poll(() => page.evaluate(() => navigator.clipboard.readText()))
			.toBe(invalidContent);

		await page.locator('#name').fill('recovered');
		await page.locator('form.page-section input[type=submit]').click();
		await expect(page).toHaveURL(`/${nip19.npubEncode(pubkey)}`);
		const saved = await new Promise<import('nostr-tools').Event>((resolve, reject) => {
			const sub = relay.subscribe([{ kinds: [0], authors: [pubkey], since: timestamp + 2 }], {
				onevent(event) {
					sub.close();
					resolve(event);
				},
				oneose() {
					reject(new Error('Recovered profile was not found'));
				}
			});
		});
		expect(JSON.parse(saved.content)).toEqual({ name: 'recovered' });
		expect(saved.tags).toEqual([
			['t', 'profile'],
			['client', 'nostter', expect.any(String), 'wss://yabu.me/']
		]);
	} finally {
		relay.close();
	}
});

test('loads newer account metadata into an open draft and notifies once', async ({
	page,
	context
}) => {
	const key = generateSecretKey();
	const pubkey = getPublicKey(key);
	const timestamp = Math.floor(Date.now() / 1000) - 30;
	const relay = await Relay.connect(e2eRelayUrl);
	const metadata = (name: string, created_at: number, extra: Record<string, unknown> = {}) =>
		finalizeEvent(
			{
				kind: 0,
				created_at,
				tags: [['client', 'external-update']],
				content: JSON.stringify({ name, custom: { retained: true }, ...extra })
			},
			key
		);
	const original = metadata('initial', timestamp);
	const whileClosed = metadata('updated while closed', timestamp + 10, { bot: true });
	const whileOpen = metadata('updated while editing', timestamp + 20);
	try {
		await relay.publish(original);
		await context.routeWebSocket('wss://**', (socket) => socket.close());
		await page.addInitScript(
			(login) => localStorage.setItem('nostter:login', login),
			nip19.nsecEncode(key)
		);
		await page.goto('/home');
		await page.getByRole('button', { name: 'OK', exact: true }).click();
		await expect(
			page.getByRole('banner').getByRole('button', { name: 'Post', exact: true })
		).toBeVisible();

		await relay.publish(whileClosed);
		await expect
			.poll(
				async () =>
					page.evaluate(async (author) => {
						const db = await new Promise<IDBDatabase>((resolve, reject) => {
							const request = indexedDB.open('cache');
							request.onsuccess = () => resolve(request.result);
							request.onerror = () => reject(request.error);
						});
						try {
							return await new Promise<string | undefined>((resolve, reject) => {
								const request = db
									.transaction('accountAddressableEvents')
									.objectStore('accountAddressableEvents')
									.get([author, 0, '']);
								request.onsuccess = () => resolve(request.result?.event?.id);
								request.onerror = () => reject(request.error);
							});
						} finally {
							db.close();
						}
					}, pubkey),
				{ timeout: 15000 }
			)
			.toBe(whileClosed.id);
		await expect(page.getByText('Profile updated', { exact: true })).toHaveCount(0);

		await page
			.getByRole('navigation')
			.getByRole('link', { name: 'Profile', exact: true })
			.click();
		await page.getByRole('link', { name: 'Edit profile' }).click();
		const name = page.locator('#name');
		const bot = page.locator('#bot');
		await expect(name).toHaveValue('updated while closed');
		await expect(bot).toBeChecked();
		await expect(page.getByText('Profile updated', { exact: true })).toHaveCount(0);
		await name.fill('unsaved local changes');
		await relay.publish(whileOpen);
		await expect(name).toHaveValue('updated while editing', { timeout: 15000 });
		await expect(bot).not.toBeChecked();
		await expect(page.getByText('Profile updated', { exact: true })).toBeVisible();
		await expect(
			page.getByText('The latest profile has been loaded. Unsaved changes have been reset.', {
				exact: true
			})
		).toBeVisible();
	} finally {
		relay.close();
	}
});

test('treats bot false as unchecked and removes bot true when saving unchecked', async ({
	page,
	context
}) => {
	const key = generateSecretKey();
	const pubkey = getPublicKey(key);
	const timestamp = Math.floor(Date.now() / 1000) - 30;
	const relay = await Relay.connect(e2eRelayUrl);
	try {
		await relay.publish(
			finalizeEvent(
				{
					kind: 0,
					created_at: timestamp,
					tags: [],
					content: JSON.stringify({ name: 'botfalse', bot: false })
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
		await page.getByRole('button', { name: 'OK', exact: true }).click();
		const bot = page.locator('#bot');
		await expect(page.locator('#name')).toHaveValue('botfalse');
		await expect(bot).not.toBeChecked();

		const external = finalizeEvent(
			{
				kind: 0,
				created_at: timestamp + 10,
				tags: [],
				content: JSON.stringify({ name: 'bottrue', bot: true })
			},
			key
		);
		await relay.publish(external);
		await expect(page.locator('#name')).toHaveValue('bottrue', { timeout: 15000 });
		await expect(bot).toBeChecked();

		await bot.uncheck();
		await page.locator('form.page-section input[type=submit]').click();
		await expect(page).toHaveURL(`/${nip19.npubEncode(pubkey)}`);
		const saved = await new Promise<import('nostr-tools').Event>((resolve, reject) => {
			const sub = relay.subscribe(
				[{ kinds: [0], authors: [pubkey], since: external.created_at + 1, limit: 1 }],
				{
					onevent(event) {
						sub.close();
						resolve(event);
					},
					oneose() {
						reject(new Error('Saved profile was not found'));
					}
				}
			);
		});
		expect(JSON.parse(saved.content)).toEqual({ name: 'bottrue' });
	} finally {
		relay.close();
	}
});

for (const scenario of [
	{ field: 'picture', update: 'during-crop' },
	{ field: 'picture', update: 'during-upload' },
	{ field: 'banner', update: 'during-upload' },
	{ field: 'picture', update: 'none' },
	{ field: 'banner', update: 'none' }
] as const) {
	test(`keeps ${scenario.field} upload consistent with a profile update ${scenario.update}`, async ({
		page,
		context
	}) => {
		const key = generateSecretKey();
		const timestamp = Math.floor(Date.now() / 1000) - 30;
		const relay = await Relay.connect(e2eRelayUrl);
		const metadata = (name: string, created_at: number) =>
			finalizeEvent(
				{
					kind: 0,
					created_at,
					tags: [],
					content: JSON.stringify({
						name,
						picture: 'https://images.example/remote-picture.png',
						banner: 'https://images.example/remote-banner.png'
					})
				},
				key
			);
		const started = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const uploadedUrl = 'https://images.example/uploaded.png';
		try {
			await relay.publish(metadata('initial', timestamp));
			await context.routeWebSocket('wss://**', (socket) => socket.close());
			await context.route('https://blossom.band/media', async (route) => {
				const method = route.request().method();
				const headers = {
					'access-control-allow-origin': '*',
					'access-control-allow-methods': 'HEAD, PUT, OPTIONS',
					'access-control-allow-headers': '*'
				};
				if (method === 'OPTIONS' || method === 'HEAD') {
					await route.fulfill({ status: 200, headers });
					return;
				}
				started.resolve();
				await release.promise;
				await route.fulfill({ status: 200, headers, json: { url: uploadedUrl } });
			});
			await page.addInitScript(
				(login) => localStorage.setItem('nostter:login', login),
				nip19.nsecEncode(key)
			);
			await page.goto('/profile');
			await page.getByRole('button', { name: 'OK', exact: true }).click();
			await expect(page.locator('#name')).toHaveValue('initial');
			await page
				.locator(`.${scenario.field} input[type=file]`)
				.setInputFiles('tests/screenshots/fixtures/avatar.svg');

			if (scenario.field === 'picture') {
				const crop = page.locator('dialog[open]');
				await expect(crop).toBeVisible();
				if (scenario.update === 'during-crop') {
					await relay.publish(metadata('remote', timestamp + 10));
					await expect(page.locator('#name')).toHaveValue('remote');
				}
				await crop.locator('input[type=submit]').click();
				if (scenario.update === 'during-crop') {
					await expect(crop).toBeHidden();
					await expect(
						page.waitForRequest(
							(request) =>
								request.url() === 'https://blossom.band/media' &&
								request.method() === 'PUT',
							{ timeout: 1000 }
						)
					).rejects.toThrow();
					await expect(page.locator(`#${scenario.field}`)).toHaveValue(
						`https://images.example/remote-${scenario.field}.png`
					);
					return;
				}
			}

			await started.promise;
			if (scenario.update === 'during-upload') {
				await relay.publish(metadata('remote', timestamp + 10));
				await expect(page.locator('#name')).toHaveValue('remote');
			}

			const response = page.waitForResponse(
				(result) =>
					result.url() === 'https://blossom.band/media' &&
					result.request().method() === 'PUT'
			);
			release.resolve();
			await response;
			if (scenario.update === 'none') {
				await expect(page.locator(`#${scenario.field}`)).toHaveValue(uploadedUrl);
			} else {
				// Let the completed response pass through the uploader and Svelte's render cycle.
				await page.evaluate(
					() =>
						new Promise((resolve) =>
							requestAnimationFrame(() => requestAnimationFrame(resolve))
						)
				);
				await expect(page.locator(`#${scenario.field}`)).toHaveValue(
					`https://images.example/remote-${scenario.field}.png`
				);
			}
		} finally {
			release.resolve();
			relay.close();
		}
	});
}
