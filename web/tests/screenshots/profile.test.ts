import { resolve } from 'node:path';
import { expect, test as base } from '@playwright/test';
import { finalizeEvent, getPublicKey, kinds, nip19, Relay } from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';
import { expectImageReady, expectRobohashReady } from './image-ready';

// Capture evidence for intermittent missing "Follows you" labels without changing the test behavior.
const test = base.extend<{ profileDiagnostics: void }>({
	profileDiagnostics: [
		async ({ page }, use, testInfo) => {
			const diagnostics: string[] = [];
			const record = (message: string) =>
				diagnostics.push(`${new Date().toISOString()} ${message}`);

			let connection = 0;
			page.on('websocket', (socket) => {
				if (socket.url() !== e2eRelayUrl) {
					return;
				}
				const id = ++connection;
				record(`[relay ${id}] ${socket.url()}`);
				socket.on('framesent', ({ payload }) => record(`[relay ${id} sent] ${payload}`));
				socket.on('framereceived', ({ payload }) =>
					record(`[relay ${id} received] ${payload}`)
				);
				socket.on('close', () => record(`[relay ${id}] closed`));
				socket.on('socketerror', (error) => record(`[relay ${id}] error: ${error}`));
			});
			page.on('console', (message) => {
				const text = message.text();
				if (
					text.startsWith('[npub contacts') ||
					text.startsWith('[connection]') ||
					text.startsWith('[follow list cache read failed]')
				) {
					record(`[browser ${message.type()}] ${text}`);
				}
			});

			await use();
			if (testInfo.status !== testInfo.expectedStatus) {
				console.log(`[profile diagnostics: ${testInfo.title}]\n${diagnostics.join('\n')}`);
			}
		},
		{ auto: true }
	]
});

const ownKey = new Uint8Array(32).fill(1);
const otherKey = new Uint8Array(32).fill(2);
const botFalseKey = new Uint8Array(32).fill(3);
const plainKey = new Uint8Array(32).fill(4);
const nip05WarningKey = new Uint8Array(32).fill(5);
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
	},
	{
		title: 'nip05-warning-profile',
		key: nip05WarningKey,
		name: 'nip05-warning-handle',
		displayName: 'NIP-05 Warning Profile',
		post: 'A post from a profile with an invalid NIP-05.',
		nip05: 'warning@nip05.example',
		followees: [ownPubkey],
		labels: ['Follows you']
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
							bot: profile.bot,
							nip05: profile.nip05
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
		await expect(page.locator('.nip05 .label')).toHaveText(profile.nip05 ? 'Unknown' : []);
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
			await expectImageReady(postItem.locator('img').first(), 192);
		} else {
			await expectRobohashReady(postItem.locator('canvas').first());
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
		await expectImageReady(page.locator('main .banner img'), 1200);
		if (index === 0) {
			await expectImageReady(page.locator('main .picture img').first(), 192);
		} else {
			await expectRobohashReady(page.locator('main .picture canvas').first());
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
		await expect(preview.locator('.name-line .label')).toHaveText(labels);
		await expect(preview.locator('.nip05 .label')).toHaveText(profile.nip05 ? 'Unknown' : []);
		if (index === 0) {
			await expectImageReady(preview.locator('.picture img'), 192);
		} else {
			await expectRobohashReady(preview.locator('.picture canvas'));
		}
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

test('japanese-labels', async ({ page }, testInfo) => {
	await page.addInitScript(() => localStorage.setItem('nostter:language', 'ja'));
	await page.goto(`/${nip19.npubEncode(otherPubkey)}`);
	const labels = ['Bot', 'フォローされています'];
	await expect(page.locator('.user-name-wrapper .label')).toHaveText(labels);

	const postItem = page.getByRole('article').filter({ hasText: profiles[1].post });
	await expect(postItem).toBeInViewport();
	await expectRobohashReady(postItem.locator('canvas').first());
	await expectImageReady(page.locator('main .banner img'), 1200);
	await expectRobohashReady(page.locator('main .picture canvas').first());
	const screen = testInfo.project.name.slice('screenshots-'.length);
	const screenshotPath = (name: string) =>
		resolve(testInfo.project.outputDir, 'ui-screenshots', 'profile', `${name}.${screen}.png`);

	await postItem.locator('.picture a').first().hover();
	const preview = page.locator('.profile-preview-card');
	await expect(preview).toBeVisible();
	await expect(preview.locator('.name-line .label')).toHaveText(labels);
	await expectRobohashReady(preview.locator('.picture canvas'));
	await page.screenshot({
		path: screenshotPath('japanese-labels-preview'),
		fullPage: false,
		animations: 'disabled'
	});

	await page.mouse.move(0, 0, { steps: 5 });
	await expect(preview).toHaveCount(0);
	await page.screenshot({
		path: screenshotPath('japanese-labels'),
		fullPage: false,
		animations: 'disabled'
	});
});
