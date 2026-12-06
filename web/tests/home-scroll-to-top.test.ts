import { expect, test } from '@playwright/test';
import { finalizeEvent, generateSecretKey, getPublicKey, kinds, nip19, Relay } from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';
import { expectLoggedInHome, publishFollowList } from './login-helpers';

test('repeated Home clicks do not restart scrolling to the top', async ({ page }) => {
	const account = generateSecretKey();
	const author = generateSecretKey();
	await publishFollowList(account, [getPublicKey(author)]);

	const relay = await Relay.connect(e2eRelayUrl);
	try {
		for (let i = 0; i < 25; i++) {
			await relay.publish(
				finalizeEvent(
					{
						kind: kinds.ShortTextNote,
						created_at: Math.floor(Date.now() / 1000) - i,
						tags: [],
						content: 'Timeline test text. '.repeat(22)
					},
					author
				)
			);
		}
	} finally {
		relay.close();
	}

	await page.goto('/');
	await page.getByRole('button', { name: 'Login', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByPlaceholder('npub or nsec').fill(nip19.npubEncode(getPublicKey(account)));
	await dialog.getByRole('button', { name: 'Login with key' }).click();
	await expectLoggedInHome(page, getPublicKey(account));

	const home = page.getByRole('navigation').getByRole('link', { name: 'Home', exact: true });
	await expect.poll(() => page.locator('main .canTransition-post').count()).toBeGreaterThan(10);

	async function scrollToTop(clicks: number): Promise<number> {
		await page.evaluate(() => window.scrollTo({ top: 1600, behavior: 'instant' }));
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

		const calls = await home.evaluate(async (link, clicks) => {
			const original = window.scrollTo;
			const scrollTo = original.bind(window);
			let calls = 0;
			window.scrollTo = (options?: ScrollToOptions | number, y?: number) => {
				if (typeof options === 'number') {
					scrollTo(options, y!);
				} else {
					if (options?.top === 0 && options.behavior === 'smooth') {
						calls++;
					}
					scrollTo(options);
				}
			};
			try {
				for (let i = 0; i < clicks; i++) {
					(link as HTMLElement).click();
					if (i < clicks - 1) {
						await new Promise((resolve) => setTimeout(resolve, 80));
					}
				}
				await new Promise((resolve) => setTimeout(resolve, 1100));
				return calls;
			} finally {
				window.scrollTo = original;
			}
		}, clicks);
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
		return calls;
	}

	const single = await scrollToTop(1);
	expect(single).toBeGreaterThan(0);
	expect(await scrollToTop(6)).toBe(single);
	expect(await scrollToTop(1)).toBe(single);
});
