import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { finalizeEvent, generateSecretKey, getPublicKey, kinds, nip19, Relay } from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';
import { expectSigningSession } from '../login-helpers';

test.use({ serviceWorkers: 'block' });

test('home suggests finding people when the signing account has no follows', async ({
	page,
	context
}, testInfo) => {
	const key = generateSecretKey();
	const pubkey = getPublicKey(key);
	const createdAt = Math.floor(Date.now() / 1000) - 2;
	const relay = await Relay.connect(e2eRelayUrl);
	try {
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

		// Enter Home with a self-follow, then change the list without remounting the page.
		await publishContacts([pubkey], createdAt);
		await context.route('https://**/*', (route) => route.abort());
		await context.routeWebSocket('wss://**', (socket) => socket.close());
		await page.addInitScript((login) => {
			localStorage.setItem('nostter:login', login);
		}, nip19.nsecEncode(key));
		await page.goto('/home');
		await expectSigningSession(page);
		await page.getByRole('button', { name: 'OK', exact: true }).click();

		const guide = page.getByRole('region', { name: 'Find people to follow' });
		const publicTimeline = guide.getByRole('link', { name: 'View the public timeline' });
		await expect(guide).toHaveCount(0);
		await publishContacts([], createdAt + 1);
		await expect(guide).toBeVisible();
		await expect(publicTimeline).toHaveAttribute('href', '/public');
		await expect(page).toHaveURL('/home');

		const content = 'A post from my own account.';
		await relay.publish(
			finalizeEvent(
				{
					kind: kinds.ShortTextNote,
					created_at: Math.floor(Date.now() / 1000),
					tags: [],
					content
				},
				key
			)
		);
		await expect(page.getByRole('article').filter({ hasText: content })).toBeVisible();
		await expect(guide).toBeVisible();

		const screen = testInfo.project.name.slice('screenshots-'.length);
		for (const colorScheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme });
			if (colorScheme === 'dark') {
				await expect(page.locator('html')).toHaveClass('dark');
			}
			await guide.screenshot({
				path: resolve(
					testInfo.project.outputDir,
					'ui-screenshots',
					'home',
					`follow-discovery.${screen}.${colorScheme}.png`
				),
				animations: 'disabled'
			});
		}

		await publishContacts([getPublicKey(generateSecretKey())], createdAt + 2);
		await expect(guide).toHaveCount(0);
		await publishContacts([], createdAt + 3);
		await publicTimeline.click();
		await expect(page).toHaveURL('/public');
	} finally {
		relay.close();
	}
});
