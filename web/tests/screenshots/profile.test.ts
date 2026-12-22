import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { finalizeEvent, getPublicKey, kinds, nip19, Relay } from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';

const ownKey = new Uint8Array(32).fill(1);
const otherKey = new Uint8Array(32).fill(2);
const ownPubkey = getPublicKey(ownKey);
const otherPubkey = getPublicKey(otherKey);
const createdAt = 1735689600;
const imageOrigin = 'https://profile-images.example';

const profiles = [
	{
		key: ownKey,
		name: 'own-handle',
		displayName: 'Own Profile',
		post: 'A post from my profile.'
	},
	{
		key: otherKey,
		name: 'other-handle',
		displayName: 'Other Profile',
		post: 'A post from another profile.'
	}
];

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

test.beforeEach(async ({ page, context }) => {
	const relay = await Relay.connect(e2eRelayUrl);
	try {
		for (const profile of profiles) {
			await relay.publish(
				finalizeEvent(
					{
						kind: kinds.Metadata,
						created_at: createdAt,
						tags: [],
						content: JSON.stringify({
							name: profile.name,
							display_name: profile.displayName,
							about: 'Sharing photos and notes from the mountains.',
							website: 'https://example.com',
							...(profile.key === ownKey
								? { picture: `${imageOrigin}/avatar.svg` }
								: {}),
							banner: `${imageOrigin}/banner.svg`
						})
					},
					profile.key
				)
			);
			await relay.publish(
				finalizeEvent(
					{
						kind: kinds.ShortTextNote,
						created_at: createdAt,
						tags: [],
						content: profile.post
					},
					profile.key
				)
			);
		}
		for (const [key, followee] of [
			[ownKey, otherPubkey],
			[otherKey, ownPubkey]
		] as const) {
			await relay.publish(
				finalizeEvent(
					{
						kind: kinds.Contacts,
						created_at: createdAt,
						tags: [['p', followee]],
						content: ''
					},
					key
				)
			);
		}
	} finally {
		relay.close();
	}

	await context.route('https://**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin === imageOrigin && ['/avatar.svg', '/banner.svg'].includes(url.pathname)) {
			await route.fulfill({
				path: resolve('tests/screenshots/fixtures', url.pathname.slice(1)),
				contentType: 'image/svg+xml'
			});
		} else {
			await route.abort();
		}
	});
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await page.goto('/');
	await page.getByRole('button', { name: 'Login', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByPlaceholder('npub or nsec').fill(nip19.nsecEncode(ownKey));
	await dialog.getByRole('button', { name: 'Login with key' }).click();
	await expect(page).toHaveURL('/home');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	// Accept cookies before fixing the clock so the consent cookie does not immediately expire.
	await page.clock.setFixedTime(new Date('2025-01-02T12:00:00Z'));
});

for (const [index, title] of ['own-profile', 'other-profile'].entries()) {
	test(title, async ({ page }, testInfo) => {
		const profile = profiles[index];
		await page.goto(`/${nip19.npubEncode(getPublicKey(profile.key))}`);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(profile.displayName);
		await expect(page.getByRole('heading', { level: 2 })).toHaveText(profile.displayName);
		await expect(page.locator('.user-name')).toContainText(profile.name);
		if (index === 0) {
			await expect(page.getByRole('link', { name: 'Edit profile' })).toBeVisible();
		} else {
			await expect(page.getByRole('button', { name: 'Following' })).toBeVisible();
			await expect(page.getByText('Follows you', { exact: true })).toBeVisible();
		}
		await expect(page.getByText('Sharing photos and notes from the mountains.')).toBeVisible();
		await expect(page.getByRole('link', { name: 'example.com/' })).toBeVisible();
		const post = page.getByRole('article').filter({ hasText: profile.post });
		await expect(post).toBeInViewport();
		if (index === 0) {
			await expect(post.locator('img').first()).toHaveJSProperty('naturalWidth', 192);
		} else {
			await expect
				.poll(() =>
					post
						.locator('canvas')
						.first()
						.evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL().length)
				)
				.toBeGreaterThan(1000);
		}
		await expect(
			page.locator('.relationships').getByRole('link', { name: '1', exact: true })
		).toBeVisible();
		await expect(page.locator('main .banner img')).toHaveJSProperty('naturalWidth', 1200);
		if (index === 0) {
			await expect(page.locator('main .picture img').first()).toHaveJSProperty(
				'naturalWidth',
				192
			);
		} else {
			await expect
				.poll(() =>
					page
						.locator('main .picture canvas')
						.first()
						.evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL().length)
				)
				.toBeGreaterThan(1000);
		}
		await page.mouse.move(0, 0);

		const screen = testInfo.project.name.slice('screenshots-'.length);
		await page.screenshot({
			path: resolve(
				testInfo.project.outputDir,
				'ui-screenshots',
				'profile',
				`${title}.${screen}.png`
			),
			fullPage: false,
			animations: 'disabled'
		});
	});
}
