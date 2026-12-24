import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { finalizeEvent, getPublicKey, kinds, nip19, Relay } from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';

const ownKey = new Uint8Array(32).fill(1);
const otherKey = new Uint8Array(32).fill(2);
const botFalseKey = new Uint8Array(32).fill(3);
const plainKey = new Uint8Array(32).fill(4);
const ownPubkey = getPublicKey(ownKey);
const otherPubkey = getPublicKey(otherKey);
const createdAt = 1735689600;
const imageOrigin = 'https://profile-images.example';

const profiles = [
	{
		title: 'own-profile',
		key: ownKey,
		name: 'own-handle',
		displayName: 'Own Profile',
		post: 'A post from my profile.',
		bot: true,
		followees: [otherPubkey],
		labels: ['Bot']
	},
	{
		title: 'other-profile',
		key: otherKey,
		name: 'other-handle',
		displayName: 'Other Profile',
		post: 'A post from another profile.',
		bot: true,
		followees: [ownPubkey],
		labels: ['Bot', 'Follows you']
	},
	{
		title: 'bot-false-profile',
		key: botFalseKey,
		name: 'bot-false-handle',
		displayName: 'Bot False Profile',
		post: 'A post from a non-bot profile.',
		bot: false,
		followees: [ownPubkey],
		labels: ['Follows you']
	},
	{
		title: 'plain-profile',
		key: plainKey,
		name: 'plain-handle',
		displayName: 'Plain Profile',
		post: 'A post from a plain profile.',
		followees: [],
		labels: []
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
							banner: `${imageOrigin}/banner.svg`,
							...('bot' in profile ? { bot: profile.bot } : {})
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
			await relay.publish(
				finalizeEvent(
					{
						kind: kinds.Contacts,
						created_at: createdAt,
						tags: profile.followees.map((pubkey) => ['p', pubkey]),
						content: ''
					},
					profile.key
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

for (const [index, profile] of profiles.entries()) {
	const { title, key, name, displayName, post, labels } = profile;
	test(title, async ({ page }, testInfo) => {
		await page.goto(`/${nip19.npubEncode(getPublicKey(key))}`);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(displayName);
		await expect(page.getByRole('heading', { level: 2 })).toHaveText(displayName);
		await expect(page.locator('.user-name')).toContainText(name);
		await expect(page.locator('.user-name-wrapper .label')).toHaveText(labels);
		if (index === 0) {
			await expect(page.getByRole('link', { name: 'Edit profile' })).toBeVisible();
		} else if (index === 1) {
			await expect(page.getByRole('button', { name: 'Following' })).toBeVisible();
		} else {
			await expect(page.getByRole('button', { name: 'Follow', exact: true })).toBeVisible();
		}
		await expect(page.getByText('Sharing photos and notes from the mountains.')).toBeVisible();
		await expect(page.getByRole('link', { name: 'example.com/' })).toBeVisible();
		const postItem = page.getByRole('article').filter({ hasText: post });
		await expect(postItem).toBeInViewport();
		if (index === 0) {
			await expect(postItem.locator('img').first()).toHaveJSProperty('naturalWidth', 192);
		} else {
			await expect
				.poll(() =>
					postItem
						.locator('canvas')
						.first()
						.evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL().length)
				)
				.toBeGreaterThan(1000);
		}
		if (index === 3) {
			await expect(
				page.locator('.relationships').getByRole('link', { name: '1', exact: true })
			).toHaveCount(0);
		} else {
			await expect(
				page.locator('.relationships').getByRole('link', { name: '1', exact: true })
			).toBeVisible();
		}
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

		const wrapper = page.locator('.user-name-wrapper');
		expect(
			await wrapper.evaluate((element) => element.scrollWidth <= element.clientWidth)
		).toBe(true);
		const wrapperBox = (await wrapper.boundingBox())!;
		for (const child of await wrapper.locator(':scope > :visible').all()) {
			const box = (await child.boundingBox())!;
			expect(box.x).toBeGreaterThanOrEqual(wrapperBox.x - 1);
			expect(box.x + box.width).toBeLessThanOrEqual(wrapperBox.x + wrapperBox.width + 1);
		}

		const screen = testInfo.project.name.slice('screenshots-'.length);
		const screenshotPath = (name: string) =>
			resolve(
				testInfo.project.outputDir,
				'ui-screenshots',
				'profile',
				`${name}.${screen}.png`
			);

		await postItem.locator('.picture a').first().hover();
		const preview = page.locator('.profile-preview-card');
		await expect(preview).toBeVisible();
		await expect(preview.locator('.label')).toHaveText(labels);
		const previewBox = (await preview.boundingBox())!;
		const nameLine = preview.locator('.name-line');
		expect(
			await nameLine.evaluate((element) => element.scrollWidth <= element.clientWidth)
		).toBe(true);
		const nameLineBox = (await nameLine.boundingBox())!;
		expect(nameLineBox.x).toBeGreaterThanOrEqual(previewBox.x - 1);
		expect(nameLineBox.x + nameLineBox.width).toBeLessThanOrEqual(
			previewBox.x + previewBox.width + 1
		);
		await page.screenshot({
			path: screenshotPath(`${title}-preview`),
			fullPage: false,
			animations: 'disabled'
		});

		await page.mouse.move(0, 0, { steps: 5 });
		await expect(preview).toHaveCount(0);
		await page.screenshot({
			path: screenshotPath(title),
			fullPage: false,
			animations: 'disabled'
		});
	});
}
