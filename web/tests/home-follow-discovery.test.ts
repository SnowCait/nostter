import { expect, test } from '@playwright/test';
import { finalizeEvent, generateSecretKey, getPublicKey, kinds, nip19, Relay } from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';
import { expectLoggedInHome, publishFollowList } from './login-helpers';

test('home keeps the follow guide hidden without a signing session', async ({ page }) => {
	const key = generateSecretKey();
	const pubkey = getPublicKey(key);
	const guide = page.getByRole('region', { name: 'Find people to follow' });

	await page.goto('/home');
	await expect(page).toHaveURL('/public');
	await expect(guide).toHaveCount(0);

	const followee = getPublicKey(generateSecretKey());
	const createdAt = Math.floor(Date.now() / 1000);
	await publishFollowList(key, [followee]);
	await page.evaluate((login) => {
		localStorage.setItem('nostter:login', login);
	}, nip19.npubEncode(pubkey));

	const profileFetched = Promise.withResolvers<void>();
	await page.routeWebSocket(e2eRelayUrl, (socket) => {
		const server = socket.connectToServer();
		server.onMessage(async (message) => {
			await profileFetched.promise;
			socket.send(message);
		});
	});
	await page.goto('/home');
	await expect(page.getByRole('status').filter({ hasText: 'Fetching profile' })).toBeVisible();
	await expect(guide).toHaveCount(0);
	profileFetched.resolve();
	await expectLoggedInHome(page, pubkey);

	const relay = await Relay.connect(e2eRelayUrl);
	try {
		await relay.publish(
			finalizeEvent(
				{ kind: kinds.Contacts, created_at: createdAt + 2, tags: [], content: '' },
				key
			)
		);
	} finally {
		relay.close();
	}
	await expect(
		page.getByRole('navigation').getByRole('link', { name: 'Home', exact: true })
	).toHaveAttribute('href', '/public');
	await expect(page).toHaveURL('/home');
	await expect(guide).toHaveCount(0);
});
