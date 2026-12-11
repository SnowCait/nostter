import { expect, test } from '@playwright/test';
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools';
import { expectLoggedInHome, publishFollowList } from './login-helpers';

for (const follows of ['empty', 'self', 'other'] as const) {
	test(`home navigation with ${follows} in the follow list`, async ({ page }) => {
		const key = generateSecretKey();
		const pubkey = getPublicKey(key);
		await publishFollowList(
			key,
			follows === 'empty'
				? []
				: [follows === 'self' ? pubkey : getPublicKey(generateSecretKey())]
		);
		await page.goto('/');
		await page.getByRole('button', { name: 'Login', exact: true }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByPlaceholder('npub or nsec').fill(nip19.nsecEncode(key));
		await dialog.getByRole('button', { name: 'Login with key' }).click();
		await expectLoggedInHome(page, pubkey);
		await page.getByRole('button', { name: 'OK', exact: true }).click();

		for (const width of [1280, 390]) {
			await page.setViewportSize({ width, height: 800 });
			const homeLink = page.locator(
				`nav ul.${width === 390 ? 'fold' : 'full'} > li:first-child > a`
			);
			await expect(homeLink).toHaveAttribute('href', '/home');
			await expect(page.locator('header.navigation .logo-icon')).toHaveAttribute(
				'href',
				'/home'
			);
			if (width === 390) {
				await expect(page.locator('main .mobile-logo')).toHaveAttribute('href', '/home');
			}
			await page.goto('/public');
			await expect(homeLink).toHaveAttribute('href', '/home');
			await homeLink.click();
			await expect(page).toHaveURL('/home');
		}
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/');
		await expectLoggedInHome(page, pubkey);
		await page.goto('/home');
		await expectLoggedInHome(page, pubkey);
	});
}

test('anonymous navigation and demo use the public timeline', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('button', { name: 'Login', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'See timeline' }).click();
	await expect(page).toHaveURL('/public');
	for (const width of [1280, 390]) {
		await page.setViewportSize({ width, height: 800 });
		await expect(
			page.locator(`nav ul.${width === 390 ? 'fold' : 'full'} > li:first-child > a`)
		).toHaveAttribute('href', '/public');
		await expect(page.locator('header.navigation .logo-icon')).toHaveAttribute('href', '/');
	}
	await page.goto('/home');
	await expect(page).toHaveURL('/public');
});
