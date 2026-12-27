import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { finalizeEvent, generateSecretKey, getPublicKey, kinds, nip19, Relay } from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';
import { expectSigningSession } from '../login-helpers';
import { expectImageReady } from './image-ready';

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

test('home suggests finding people when the signing account has no follows', async ({
	page,
	context
}, testInfo) => {
	const key = new Uint8Array(32).fill(testInfo.project.name === 'screenshots-desktop' ? 51 : 52);
	const pubkey = getPublicKey(key);
	const createdAt = 1735775998;
	const relay = await Relay.connect(e2eRelayUrl);
	try {
		await relay.publish(
			finalizeEvent(
				{
					kind: kinds.Metadata,
					created_at: createdAt,
					tags: [],
					content: JSON.stringify({
						name: 'home-user',
						display_name: 'Home User',
						picture: 'https://profile-images.example/avatar.svg'
					})
				},
				key
			)
		);
		const publishContacts = (followees: string[], created_at: number) =>
			relay.publish(
				finalizeEvent(
					{
						kind: kinds.Contacts,
						created_at,
						tags: followees.map((followee) => ['p', followee]),
						content: ''
					},
					key
				)
			);

		await publishContacts([], createdAt);
		await context.route('https://**/*', (route) => {
			if (route.request().url() === 'https://profile-images.example/avatar.svg') {
				return route.fulfill({
					path: resolve('tests/screenshots/fixtures/avatar.svg'),
					contentType: 'image/svg+xml'
				});
			}
			return route.abort();
		});
		await context.routeWebSocket('wss://**', (socket) => socket.close());
		await page.addInitScript((login) => {
			localStorage.setItem('nostter:login', login);
		}, nip19.nsecEncode(key));
		await page.goto('/public');
		await page.getByRole('button', { name: 'OK', exact: true }).click();
		await page.clock.setFixedTime(new Date('2025-01-02T00:00:00Z'));
		await page.goto('/home');
		await expectSigningSession(page);

		const guide = page.getByRole('region', { name: 'Find people to follow' });
		const publicTimeline = guide.getByRole('link', { name: 'View the public timeline' });
		await expect(guide).toBeVisible();
		await expect(publicTimeline).toHaveAttribute('href', '/public');
		await expect(page).toHaveURL('/home');
		await publishContacts([pubkey], createdAt + 1);
		await expect(guide).toHaveCount(0);
		await publishContacts([], createdAt + 2);
		await expect(guide).toBeVisible();

		const content = 'A post from my own account.';
		const postTime = createdAt + 2;
		await relay.publish(
			finalizeEvent(
				{
					kind: kinds.ShortTextNote,
					created_at: postTime,
					tags: [],
					content
				},
				key
			)
		);
		const post = page.getByRole('article').filter({ hasText: content });
		await expect(post).toBeInViewport();
		await expect(post.getByText('Home User', { exact: true }).first()).toBeVisible();
		await expectImageReady(post.locator('img').first(), 192);
		await expect(guide).toBeVisible();
		await page.clock.setFixedTime(new Date((postTime + 60) * 1000));
		await page.mouse.move(0, 0);

		const screen = testInfo.project.name.slice('screenshots-'.length);
		for (const colorScheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme });
			if (colorScheme === 'dark') {
				await expect(page.locator('html')).toHaveClass('dark');
			}
			await page.screenshot({
				path: resolve(
					testInfo.project.outputDir,
					'ui-screenshots',
					'home',
					`follow-discovery.${screen}.${colorScheme}.png`
				),
				animations: 'disabled',
				fullPage: false
			});
		}

		await publishContacts([getPublicKey(generateSecretKey())], createdAt + 3);
		await expect(guide).toHaveCount(0);
		await publishContacts([], createdAt + 4);
		await publicTimeline.click();
		await expect(page).toHaveURL('/public');
	} finally {
		relay.close();
	}
});
