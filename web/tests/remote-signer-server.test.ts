import { expect, test, type Page } from '@playwright/test';
import { BunkerSigner, parseBunkerInput } from 'nostr-tools/nip46';
import { nsecEncode } from 'nostr-tools/nip19';
import { generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure';
import { e2eRelayUrl } from './e2e-relay-url';
import { publishFollowList } from './login-helpers';

const relay = 'wss://ephemeral.snowflare.cc/';

function signerSettings(page: Page) {
	return page
		.getByRole('heading', { name: 'Work as Remote Signer (experimental)' })
		.locator('..');
}

test('runs the remote signer in one tab, restores pairing, and clears credentials on disable', async ({
	context,
	page
}) => {
	// Route the production server's fixed relay to the same local relay used by the E2E suite.
	await context.routeWebSocket(
		(url) => url.href === relay,
		(route) => {
			const socket = new WebSocket(e2eRelayUrl);
			const ready = new Promise<void>((resolve) =>
				socket.addEventListener('open', () => resolve(), { once: true })
			);
			route.onMessage((message) => {
				if (typeof message !== 'string') {
					return;
				}
				void ready.then(() => {
					if (socket.readyState === WebSocket.OPEN) {
						socket.send(message);
					}
				});
			});
			route.onClose(() => socket.close());
			socket.addEventListener('message', ({ data }) => route.send(data));
			socket.addEventListener('close', () => route.close());
		}
	);
	await context.route('https://ephemeral.snowflare.cc/', (route) =>
		route.fulfill({ json: { name: 'Local E2E relay' } })
	);
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await context.addInitScript(() => {
		Reflect.deleteProperty(globalThis, 'DisposableStack');
		for (const method of ['union', 'intersection', 'difference', 'symmetricDifference']) {
			Reflect.deleteProperty(Set.prototype, method);
		}
	});

	const key = generateSecretKey();
	const pubkey = getPublicKey(key);
	const storageKey = 'nostter:remote-signer:' + pubkey;
	const malformedKey = 'nostter:remote-signer:' + 'f'.repeat(64);
	const malformedValue = '{"secretKey":"malformed-secret"';
	await publishFollowList(key, [getPublicKey(generateSecretKey())]);
	await page.goto('/');
	await page.evaluate(
		({ login, malformedKey, malformedValue }) => {
			localStorage.setItem('nostter:login', login);
			localStorage.setItem('nostter:preference:developer-mode', 'true');
			localStorage.setItem('nostter:remote-signer:secret', '"legacy-secret"');
			localStorage.setItem('nostter:remote-signer:client-pubkey', '"legacy-client"');
			localStorage.setItem(malformedKey, malformedValue);
		},
		{ login: nsecEncode(key), malformedKey, malformedValue }
	);
	await page.goto('/preferences');

	const running = 'The remote signer is running in this tab.';
	const waiting = 'Waiting for the other tab to release the remote signer.';
	await expect(
		signerSettings(page).getByRole('button', { name: 'Enable', exact: true })
	).toBeVisible();
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	expect(await page.evaluate(() => typeof globalThis.DisposableStack)).toBe('undefined');
	await signerSettings(page).getByRole('button', { name: 'Enable', exact: true }).click();
	await expect(page.getByText(running, { exact: true })).toBeVisible();

	const copy = page.getByRole('button', { name: 'Copy Bunker URL' });
	await copy.click();
	await expect(copy).toBeDisabled();
	const bunkerUrl = await page.evaluate(() => navigator.clipboard.readText());
	const bunker = await parseBunkerInput(bunkerUrl);
	expect(bunker?.relays).toEqual([relay]);
	expect(bunker?.pubkey === pubkey).toBe(false);
	const client = BunkerSigner.fromBunker(generateSecretKey(), {
		...bunker!,
		relays: [e2eRelayUrl]
	});
	try {
		await client.connect();
		expect(await client.sendRequest('switch_relays', [])).toBe('null');
		expect(await client.getPublicKey()).toBe(pubkey);
		const signed = await client.signEvent({
			kind: 1,
			content: 'test',
			created_at: 0,
			tags: []
		});
		expect(signed.pubkey).toBe(pubkey);
		expect(verifyEvent({ ...signed })).toBe(true);

		const other = await context.newPage();
		await other.goto('/preferences');
		await expect(other.getByText(waiting, { exact: true })).toBeVisible();
		await expect(other.getByRole('button', { name: 'Copy Bunker URL' })).toHaveCount(0);
		const storage = other
			.getByRole('heading', { name: 'Local storage' })
			.locator('..')
			.locator('code');
		const displayed = JSON.parse((await storage.textContent())!);
		const { enabled, secretKey, sessions } = JSON.parse(displayed[storageKey]);
		expect(enabled).toBe(true);
		expect(secretKey).toBe('***');
		expect(sessions).toHaveLength(1);
		expect(displayed[malformedKey]).toBe('***');
		expect(displayed['nostter:login']).toBe('nsec1***');
		expect(displayed['nostter:remote-signer:secret']).toBeUndefined();
		expect(displayed['nostter:remote-signer:client-pubkey']).toBeUndefined();

		await page.reload();
		await expect(other.getByText(running, { exact: true })).toBeVisible();
		await expect(page.getByText(waiting, { exact: true })).toBeVisible();
		await client.ping();

		await signerSettings(page).getByRole('button', { name: 'Disable', exact: true }).click();
		await expect(
			signerSettings(other).getByRole('button', { name: 'Enable', exact: true })
		).toBeVisible();
		expect(
			await other.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey)
		).toEqual({
			enabled: false,
			sessions: []
		});

		await signerSettings(other).getByRole('button', { name: 'Enable', exact: true }).click();
		await expect
			.poll(
				async () =>
					(await other.getByText(running, { exact: true }).isVisible()) ||
					(await page.getByText(running, { exact: true }).isVisible())
			)
			.toBe(true);
		const owner = (await other.getByText(running, { exact: true }).isVisible()) ? other : page;
		const copyReplacement = owner.getByRole('button', { name: 'Copy Bunker URL' });
		await copyReplacement.click();
		await expect(copyReplacement).toBeDisabled();
		const replacement = await parseBunkerInput(
			await owner.evaluate(() => navigator.clipboard.readText())
		);
		expect(replacement).not.toBeNull();
		expect(replacement?.pubkey === bunker?.pubkey).toBe(false);

		const waitingTab = owner === other ? page : other;
		await waitingTab.getByRole('checkbox', { name: 'Saved', exact: true }).check();
		await waitingTab.getByRole('button', { name: 'Logout', exact: true }).click();
		await expect(
			signerSettings(owner).getByRole('button', { name: 'Enable', exact: true })
		).toBeVisible();
		expect(await owner.evaluate((key) => localStorage.getItem(key), storageKey)).toBeNull();
	} finally {
		await client.close();
	}
});
