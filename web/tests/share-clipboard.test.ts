import { expect, test } from '@playwright/test';
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools';

test('profile copy reports the result after the clipboard write settles', async ({ page }) => {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'canShare', { value: undefined });
		Object.defineProperty(navigator.clipboard, 'writeText', {
			value: () =>
				new Promise<void>((resolve, reject) => {
					Object.assign(window, { resolveClipboard: resolve, rejectClipboard: reject });
				})
		});
	});
	await page.goto('/' + nip19.npubEncode(getPublicKey(generateSecretKey())));

	const button = page
		.locator('.user-info .profile .actions .buttons > div')
		.first()
		.locator('button');
	await button.click();
	await expect(button).toBeDisabled();
	await expect(button.locator('svg.tabler-icon-clipboard')).toBeVisible();
	await expect(button.locator('svg.tabler-icon-clipboard-check')).toHaveCount(0);
	await page.evaluate(() =>
		(window as unknown as { rejectClipboard: () => void }).rejectClipboard()
	);
	await expect(page.getByText('Could not copy to the clipboard.')).toBeVisible();
	await expect(button).toBeEnabled();
	await expect(button.locator('svg.tabler-icon-clipboard')).toBeVisible();
	await expect(button.locator('svg.tabler-icon-clipboard-check')).toHaveCount(0);

	await button.click();
	await expect(button).toBeDisabled();
	await expect(button.locator('svg.tabler-icon-clipboard')).toBeVisible();
	await expect(button.locator('svg.tabler-icon-clipboard-check')).toHaveCount(0);
	await page.evaluate(() =>
		(window as unknown as { resolveClipboard: () => void }).resolveClipboard()
	);
	await expect(button).toBeEnabled();
	await expect(button.locator('svg.tabler-icon-clipboard-check')).toBeVisible();
});
