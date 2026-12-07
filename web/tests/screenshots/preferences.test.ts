import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { getPublicKey, nip19 } from 'nostr-tools';
import { publishFollowList } from '../login-helpers';

const key = new Uint8Array(32).fill(1);
const pubkey = getPublicKey(key);
const clients = [
	{
		pubkey: getPublicKey(new Uint8Array(32).fill(2)),
		relays: ['wss://ephemeral.snowflare.cc/'],
		metadata: { name: 'Example client' }
	},
	{ pubkey: getPublicKey(new Uint8Array(32).fill(3)), relays: ['wss://ephemeral.snowflare.cc/'] }
];

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

for (const state of ['preferences', 'signer-disabled', 'signer-empty', 'signer-clients'] as const) {
	test(state, async ({ page, context }, testInfo) => {
		await publishFollowList(key, [clients[0].pubkey]);
		await context.route('https://**/*', (route) => {
			if (route.request().resourceType() === 'image') {
				return route.fulfill({
					path: resolve('tests/screenshots/fixtures/avatar.svg'),
					contentType: 'image/svg+xml'
				});
			}
			return route.abort();
		});
		await context.routeWebSocket('wss://**', (socket) => socket.close());
		await page.goto('/');
		await page.evaluate(
			({ login, developer }) => {
				localStorage.setItem('nostter:login', login);
				localStorage.setItem(
					'nostter:preference:developer-mode',
					JSON.stringify(developer)
				);
			},
			{ login: nip19.nsecEncode(key), developer: state !== 'preferences' }
		);

		if (state === 'signer-empty' || state === 'signer-clients') {
			await page.evaluate(
				({ pubkey, sessions }) =>
					new Promise<void>((resolve, reject) => {
						const open = indexedDB.open('remote-signer', 1);
						open.onupgradeneeded = () =>
							open.result.createObjectStore('accounts', { keyPath: 'pubkey' });
						open.onerror = () => reject(open.error);
						open.onsuccess = () => {
							const db = open.result;
							const transaction = db.transaction('accounts', 'readwrite');
							transaction
								.objectStore('accounts')
								.put({ pubkey, secretKey: '04'.repeat(32), sessions });
							transaction.oncomplete = () => {
								db.close();
								resolve();
							};
							transaction.onerror = () => reject(transaction.error);
						};
					}),
				{ pubkey, sessions: state === 'signer-clients' ? clients : [] }
			);
		}

		await page.goto('/preferences');
		await page.getByRole('button', { name: 'OK', exact: true }).click();
		await page.clock.setFixedTime(new Date('2025-01-02T12:00:00Z'));
		await page.reload();
		const settings = page
			.getByRole('heading', { name: 'Work as Remote Signer (experimental)' })
			.locator('..');
		if (state === 'preferences') {
			await expect(
				page.getByRole('heading', { name: 'Preferences', exact: true })
			).toBeVisible();
			await expect(page.getByRole('button', { name: 'Logout', exact: true })).toBeVisible();
			await expect(settings).toHaveCount(0);
		} else if (state === 'signer-disabled') {
			await expect(
				settings.getByRole('button', { name: 'Enable', exact: true })
			).toBeVisible();
		} else {
			await expect(
				settings.getByText('The remote signer is running in this tab.')
			).toBeVisible();
			if (state === 'signer-empty') {
				await expect(settings.getByText('No authorized clients.')).toBeVisible();
			} else {
				await expect(settings.getByText('Example client', { exact: true })).toBeVisible();
				for (const client of clients) {
					await expect(
						settings.getByText(nip19.npubEncode(client.pubkey), { exact: true })
					).toBeVisible();
				}
			}
		}
		await page.mouse.move(0, 0);
		const screen = testInfo.project.name.slice('screenshots-'.length);
		const path = resolve(
			testInfo.project.outputDir,
			'ui-screenshots',
			'preferences',
			`${state}.${screen}.png`
		);
		if (state === 'preferences') {
			await page
				.locator('main')
				.filter({ has: page.getByRole('heading', { name: 'Preferences', exact: true }) })
				.screenshot({ path, animations: 'disabled' });
		} else {
			await settings.screenshot({ path, animations: 'disabled' });
		}
	});
}
