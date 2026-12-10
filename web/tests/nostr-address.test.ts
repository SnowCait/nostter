import { expect, test } from '@playwright/test';
import { finalizeEvent, generateSecretKey, getPublicKey, kinds, nip19, Relay } from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';
import { publishFollowList } from './login-helpers';

test('shows verification results and reuses them for diagnostics', async ({ page, context }) => {
	const profiles = Array.from({ length: 4 }, () => {
		const key = generateSecretKey();
		return { key, pubkey: getPublicKey(key) };
	});
	const relay = await Relay.connect(e2eRelayUrl);
	try {
		for (const [index, profile] of profiles.entries()) {
			await relay.publish(
				finalizeEvent(
					{
						kind: kinds.Metadata,
						created_at: 1735689600,
						tags: [],
						content: JSON.stringify({
							name: `Profile ${index}`,
							nip05: `user${index}@nip05.example`
						})
					},
					profile.key
				)
			);
		}
	} finally {
		relay.close();
	}
	await publishFollowList(profiles[0].key, [profiles[1].pubkey, profiles[2].pubkey]);

	let requests = 0;
	await context.route('https://nip05.example/.well-known/nostr.json?*', (route) => {
		requests++;
		const name = new URL(route.request().url()).searchParams.get('name');
		if (name === 'user3') {
			return route.abort();
		}
		const names =
			name === 'user0'
				? { user0: profiles[0].pubkey }
				: name === 'user1'
					? { user1: profiles[0].pubkey }
					: {};
		return route.fulfill({ json: { names }, headers: { 'access-control-allow-origin': '*' } });
	});

	await page.goto('/');
	await page.getByRole('button', { name: 'Login', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByPlaceholder('npub or nsec').fill(nip19.nsecEncode(profiles[0].key));
	await dialog.getByRole('button', { name: 'Login with key' }).click();
	await expect(page).toHaveURL('/home');
	await page.getByRole('button', { name: 'OK', exact: true }).click();

	for (const [index, profile] of profiles.entries()) {
		await page.goto(`/${nip19.npubEncode(profile.pubkey)}`);
		const address = page
			.locator('.nip05')
			.filter({ hasText: `user${index}@nip05.example` })
			.first();
		await expect(address).toBeVisible();
		if (index === 0) {
			await expect(address.locator('.tabler-icon-rosette-discount-check')).toBeVisible();
		} else {
			await expect(
				address.getByText(index === 3 ? 'Unknown' : 'Impersonation', { exact: true })
			).toBeVisible();
		}
		if (index === 2) {
			const before = requests;
			await address.getByRole('button').click();
			await expect(page.getByRole('dialog').getByText('Username not found')).toBeVisible();
			expect(requests).toBe(before);
			await page.keyboard.press('Escape');
			const updateRelay = await Relay.connect(e2eRelayUrl);
			try {
				await updateRelay.publish(
					finalizeEvent(
						{
							kind: kinds.Metadata,
							created_at: Math.floor(Date.now() / 1000),
							tags: [],
							content: JSON.stringify({
								name: 'Updated profile',
								nip05: 'user2@nip05.example'
							})
						},
						profile.key
					)
				);
			} finally {
				updateRelay.close();
			}
			await expect(
				page.getByRole('heading', { name: 'Updated profile', exact: true, level: 2 })
			).toBeVisible();
			await expect(address.getByText('Impersonation', { exact: true })).toBeVisible();
			expect(requests).toBe(before);
		}
	}
});
