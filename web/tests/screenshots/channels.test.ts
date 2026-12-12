import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { finalizeEvent, getPublicKey, nip19, Relay } from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';
import { expectSigningSession } from '../login-helpers';

const imageOrigin = 'https://channel-images.example';
const createdAt = 1735689600;

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

test('channel pages', async ({ page, context }, testInfo) => {
	test.setTimeout(90000);
	const offset = testInfo.project.name === 'screenshots-desktop' ? 0 : 10;
	const ownKey = new Uint8Array(32).fill(101 + offset);
	const otherKey = new Uint8Array(32).fill(102 + offset);
	const otherPubkey = getPublicKey(otherKey);
	const shortChannel = finalizeEvent(
		{
			kind: 40,
			created_at: createdAt + 10,
			tags: [],
			content: JSON.stringify({
				name: 'Mountain chat',
				about: 'A place to share mountain stories.',
				picture: `${imageOrigin}/avatar.svg`
			})
		},
		ownKey
	);
	const longChannel = finalizeEvent(
		{
			kind: 40,
			created_at: createdAt + 20,
			tags: [],
			content: JSON.stringify({ name: 'Travel chat', about: 'Travel plans and memories.' })
		},
		ownKey
	);
	const relay = await Relay.connect(e2eRelayUrl);
	try {
		for (const [key, name] of [
			[ownKey, 'Alice'],
			[otherKey, 'Bob']
		] as const) {
			await relay.publish(
				finalizeEvent(
					{
						kind: 0,
						created_at: createdAt,
						tags: [],
						content: JSON.stringify({
							name: name.toLowerCase(),
							display_name: name,
							picture: `${imageOrigin}/avatar.svg`
						})
					},
					key
				)
			);
		}
		await relay.publish(shortChannel);
		await relay.publish(longChannel);
		await relay.publish(
			finalizeEvent(
				{
					kind: 10005,
					created_at: createdAt,
					tags: [
						['e', shortChannel.id],
						['e', longChannel.id]
					],
					content: ''
				},
				ownKey
			)
		);
		await relay.publish(
			finalizeEvent(
				{
					kind: 3,
					created_at: createdAt,
					tags: [['p', otherPubkey]],
					content: ''
				},
				ownKey
			)
		);
		const messages = [
			{ key: ownKey, time: createdAt + 3600, content: 'Welcome to Mountain chat!' },
			{ key: ownKey, time: createdAt + 3660, content: 'The trail is open today.' },
			{ key: otherKey, time: createdAt + 86400, content: 'I will bring a map.' }
		];
		for (const message of messages) {
			await relay.publish(
				finalizeEvent(
					{
						kind: 42,
						created_at: message.time,
						tags: [['e', shortChannel.id, '', 'root']],
						content: message.content
					},
					message.key
				)
			);
		}
		for (let i = 0; i < 30; i++) {
			await relay.publish(
				finalizeEvent(
					{
						kind: 42,
						created_at: createdAt + (i < 15 ? 3600 : 86400) + i * 600,
						tags: [['e', longChannel.id, '', 'root']],
						content: `Travel message ${String(i + 1).padStart(2, '0')}: sharing a plan for our next trip.`
					},
					i % 3 === 0 ? ownKey : otherKey
				)
			);
		}
	} finally {
		relay.close();
	}

	await context.route('**/*', (route) => {
		const url = new URL(route.request().url());
		if (url.href === `${imageOrigin}/avatar.svg`) {
			return route.fulfill({
				path: resolve('tests/screenshots/fixtures/avatar.svg'),
				contentType: 'image/svg+xml'
			});
		}
		if (url.origin === 'http://localhost:4173') {
			return route.continue();
		}
		return route.abort();
	});
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await page.addInitScript(
		(login) => localStorage.setItem('nostter:login', login),
		nip19.nsecEncode(ownKey)
	);
	await page.goto('/public');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await page.clock.setFixedTime(new Date('2025-01-03T12:00:00Z'));
	await expectSigningSession(page);
	const screen = testInfo.project.name.slice('screenshots-'.length);

	async function capture(name: string) {
		await page.mouse.move(0, 0);
		for (const colorScheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme });
			if (colorScheme === 'dark') {
				await expect(page.locator('html')).toHaveClass('dark');
			} else {
				await expect(page.locator('html')).not.toHaveClass('dark');
			}
			await page.screenshot({
				path: resolve(
					testInfo.project.outputDir,
					'ui-screenshots',
					'channels',
					`${name}.${screen}.${colorScheme}.png`
				),
				animations: 'disabled',
				fullPage: false
			});
		}
	}

	await page.goto('/channels');
	await expect(page.getByRole('heading', { name: 'Channels', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Create channel' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Mountain chat' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Travel chat' })).toBeVisible();
	const channelEntries = page.locator('.navigable-event');
	await expect(
		channelEntries.filter({ hasText: 'Travel chat' }).getByText('Alice', { exact: true })
	).toBeVisible();
	await expect(
		channelEntries.filter({ hasText: 'Mountain chat' }).getByText('Alice', { exact: true })
	).toBeVisible();
	for (const image of await channelEntries.locator('img').all()) {
		await expect(image).toHaveJSProperty('naturalWidth', 192);
	}
	await capture('list');

	await page.getByRole('button', { name: 'Create channel' }).click();
	const createDialog = page.getByRole('dialog');
	await expect(createDialog.getByLabel('Channel Name (required)')).toBeVisible();
	await expect(createDialog.getByLabel('Description')).toBeVisible();
	await expect(createDialog.getByLabel('Picture URL')).toBeVisible();
	await capture('create-dialog');
	await page.keyboard.press('Escape');
	await expect(createDialog).toBeHidden();

	await page.goto(`/channels/${nip19.neventEncode({ id: shortChannel.id })}`);
	await expect(page.getByRole('heading', { name: 'Mountain chat' })).toBeVisible();
	await expect(page.getByPlaceholder('Message', { exact: true })).toBeVisible();
	await expect(
		page.locator('.message:visible').filter({ hasText: 'I will bring a map.' })
	).toBeInViewport({ timeout: 15000 });
	await expect(page.locator('header .avatar img')).toHaveJSProperty('naturalWidth', 192);
	await expect(
		page.locator('.message:visible').getByRole('link', { name: 'Alice', exact: true }).first()
	).toBeVisible();
	await expect(
		page.locator('.message:visible').getByRole('link', { name: 'Bob', exact: true }).first()
	).toBeVisible();
	for (const image of await page.locator('.message:visible > .left img').all()) {
		await expect(image).toHaveJSProperty('naturalWidth', 192);
	}
	await capture('detail-few');

	await page.getByTitle('Description', { exact: true }).click();
	const details = page.getByRole('dialog');
	await expect(details.getByRole('heading', { name: 'Mountain chat' })).toBeVisible();
	await expect(details.getByText('A place to share mountain stories.')).toBeVisible();
	await expect(details.getByText('Alice', { exact: true })).toBeVisible();
	for (const image of await details.locator('img').all()) {
		await expect(image).toHaveJSProperty('naturalWidth', 192);
	}
	await capture('info-dialog');
	await page.keyboard.press('Escape');
	await expect(details).toBeHidden();

	await page.getByTitle('Menu', { exact: true }).click();
	await expect(page.getByRole('menu')).toBeVisible();
	await capture('menu');
	await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toBeHidden();

	const message = page.locator('.message:visible').filter({ hasText: 'I will bring a map.' });
	await message.click();
	await expect(message.getByTitle('Reply', { exact: true })).toBeVisible();
	await message.getByTitle('Reply', { exact: true }).click();
	await expect(page.getByText('Reply to', { exact: false })).toBeVisible();
	await expect(message.getByTitle('Reply', { exact: true })).toBeVisible();
	await capture('reply');

	await page.goto(`/channels/${nip19.neventEncode({ id: longChannel.id })}`);
	await expect(page.getByRole('heading', { name: 'Travel chat' })).toBeVisible();
	await expect(
		page.locator('.message:visible').filter({ hasText: 'Travel message 30:' })
	).toBeInViewport();
	await expect
		.poll(() => page.evaluate(() => document.documentElement.scrollHeight > innerHeight))
		.toBe(true);
	const lastMessage = page.locator('.message:visible').filter({ hasText: 'Travel message 30:' });
	await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
	await expect
		.poll(async () => {
			const message = await lastMessage.boundingBox();
			const composer = await page.locator('.composer').boundingBox();
			return (
				message !== null && composer !== null && message.y + message.height <= composer.y
			);
		})
		.toBe(true);
	await expect(lastMessage.locator('.left img')).toHaveJSProperty('naturalWidth', 192);
	await expect(page.getByPlaceholder('Message', { exact: true })).toBeVisible();
	await capture('detail-many');
});
