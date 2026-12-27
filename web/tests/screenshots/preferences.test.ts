import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { finalizeEvent, getPublicKey, kinds, nip19, Relay } from 'nostr-tools';
import { expectSigningSession, publishFollowList } from '../login-helpers';
import { e2eRelayUrl } from '../e2e-relay-url';
import { expectImageReady } from './image-ready';

const key = new Uint8Array(32).fill(41);
const pubkey = getPublicKey(key);
const clients = [
	{
		pubkey: getPublicKey(new Uint8Array(32).fill(42)),
		relays: ['wss://ephemeral.snowflare.cc/'],
		metadata: {
			name: 'Example client',
			url: 'https://client.example/path',
			image: 'https://client.example/icon.svg'
		}
	},
	{
		pubkey: getPublicKey(new Uint8Array(32).fill(43)),
		relays: ['wss://ephemeral.snowflare.cc/']
	},
	{
		pubkey: getPublicKey(new Uint8Array(32).fill(44)),
		relays: ['wss://ephemeral.snowflare.cc/'],
		metadata: { url: 'https://another.example/path' }
	}
];

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

for (const state of ['preferences', 'signer-disabled', 'signer-empty', 'signer-clients'] as const) {
	test(state, async ({ page, context }, testInfo) => {
		const relay = await Relay.connect(e2eRelayUrl);
		try {
			await relay.publish(
				finalizeEvent(
					{
						kind: kinds.Metadata,
						created_at: 1735689600,
						tags: [],
						content: JSON.stringify({
							name: 'preferences-user',
							display_name: 'Preferences User',
							picture: 'https://profile-images.example/avatar.svg'
						})
					},
					key
				)
			);
		} finally {
			relay.close();
		}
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
				({ pubkey, sessions, labels }) =>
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
								.put({ pubkey, secretKey: '04'.repeat(32), sessions, labels });
							transaction.oncomplete = () => {
								db.close();
								resolve();
							};
							transaction.onerror = () => reject(transaction.error);
						};
					}),
				{
					pubkey,
					sessions: state === 'signer-clients' ? clients : [],
					labels:
						state === 'signer-clients' ? { [clients[0].pubkey]: 'My phone' } : undefined
				}
			);
		}

		await page.goto('/preferences');
		await page.getByRole('button', { name: 'OK', exact: true }).click();
		await page.clock.setFixedTime(new Date('2025-01-02T12:00:00Z'));
		await page.reload();
		await expectSigningSession(page);
		const preview = page
			.getByRole('article')
			.filter({ hasText: 'This is how a post will look.' });
		await expect(preview.getByText('Preferences User', { exact: true })).toBeVisible();
		await expectImageReady(preview.locator('img').first(), 192);
		const settings = page
			.getByRole('heading', { name: 'Work as Remote Signer (experimental)' })
			.locator('..');
		if (state === 'preferences') {
			await expect(
				page.getByRole('heading', { name: 'Preferences', exact: true })
			).toBeVisible();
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
				await expect(settings.getByText('client.example', { exact: true })).toBeVisible();
				await expect(settings.getByText('another.example', { exact: true })).toBeVisible();
				await expect(settings.getByText('Unknown client', { exact: true })).toBeVisible();
				await expect(settings.getByText('My phone', { exact: true })).toBeVisible();
				await expect(
					settings.getByRole('button', { name: 'Actions for another.example' })
				).toBeVisible();
				await expectImageReady(
					settings.locator('img[src="https://client.example/icon.svg"]'),
					192
				);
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
				.screenshot({
					path,
					animations: 'disabled',
					style: '@media (max-width: 600px) { header.navigation { visibility: hidden !important; } }'
				});
		} else {
			await settings.screenshot({
				path,
				animations: 'disabled',
				// The header is outside the capture; removing it avoids a half-device-pixel clip origin.
				style: 'main > header { display: none !important; }'
			});
		}
	});
}
