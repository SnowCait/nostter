import { expect, test, type Page } from '@playwright/test';
import { BunkerSigner, createNostrConnectURI, parseBunkerInput } from 'nostr-tools/nip46';
import { nsecEncode } from 'nostr-tools/nip19';
import { SimplePool } from 'nostr-tools/pool';
import { generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure';
import { e2eRelayUrl } from './e2e-relay-url';
import { publishFollowList } from './login-helpers';

const relay = 'wss://ephemeral.snowflare.cc/';
type AccountWrites = { requested: number; recordsWritten: number };

function accountWrites(page: Page) {
	return page.evaluate(
		() => (window as typeof window & { accountWrites: AccountWrites }).accountWrites
	);
}

async function withBlockedAccountWrites(page: Page, work: () => Promise<void>) {
	await page.evaluate(
		() =>
			new Promise<void>((ready, reject) => {
				const open = indexedDB.open('remote-signer');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const db = open.result;
					const transaction = db.transaction('accounts', 'readwrite');
					const accounts = transaction.objectStore('accounts');
					let released = false;
					window.addEventListener('release-account-writes', () => (released = true), {
						once: true
					});
					transaction.oncomplete = () => db.close();
					const hold = () => {
						if (!released) {
							accounts.count().onsuccess = hold;
						}
					};
					accounts.count().onsuccess = () => {
						hold();
						ready();
					};
				};
			})
	);
	try {
		await work();
	} finally {
		await page.evaluate(() => window.dispatchEvent(new Event('release-account-writes')));
	}
}

function readAccountSessions(page: Page) {
	return page.evaluate(
		() =>
			new Promise<Array<{ pubkey: string; sessionCount: number }>>((resolve, reject) => {
				const open = indexedDB.open('remote-signer');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const db = open.result;
					const rows = db.transaction('accounts').objectStore('accounts').getAll();
					rows.onerror = () => reject(rows.error);
					rows.onsuccess = () => {
						db.close();
						resolve(
							rows.result.map(({ pubkey, sessions }) => ({
								pubkey,
								sessionCount: sessions.length
							}))
						);
					};
				};
			})
	);
}

function signerSettings(page: Page) {
	return page
		.getByRole('heading', { name: 'Work as Remote Signer (experimental)' })
		.locator('..');
}

test('pairs and signs across tab handoff and serializes concurrent credential changes', async ({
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
	await context.route('https://client.example/icon.png', (route) => route.abort());
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await context.addInitScript(() => {
		Reflect.deleteProperty(globalThis, 'DisposableStack');
		for (const method of ['union', 'intersection', 'difference', 'symmetricDifference']) {
			Reflect.deleteProperty(Set.prototype, method);
		}
		const accountWrites: AccountWrites = { requested: 0, recordsWritten: 0 };
		Object.assign(window, { accountWrites });
		const transaction = IDBDatabase.prototype.transaction;
		IDBDatabase.prototype.transaction = function (...args) {
			const result = transaction.apply(this, args);
			if (this.name === 'remote-signer' && result.mode === 'readwrite') {
				accountWrites.requested++;
			}
			return result;
		};
		for (const method of ['add', 'put'] as const) {
			const write = IDBObjectStore.prototype[method];
			IDBObjectStore.prototype[method] = function (...args) {
				if (this.transaction.db.name === 'remote-signer') {
					accountWrites.recordsWritten++;
				}
				return write.apply(this, args);
			};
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
		({ login, storageKey, malformedKey, malformedValue }) => {
			localStorage.setItem('nostter:login', login);
			localStorage.setItem('nostter:preference:developer-mode', 'true');
			localStorage.setItem('nostter:remote-signer:secret', '"legacy-secret"');
			localStorage.setItem('nostter:remote-signer:client-pubkey', '"legacy-client"');
			localStorage.setItem(
				storageKey,
				JSON.stringify({
					enabled: true,
					secretKey: 'legacy-secret',
					sessions: [{ pubkey: 'b'.repeat(64), relays: ['wss://relay.example/'] }]
				})
			);
			localStorage.setItem(malformedKey, malformedValue);
		},
		{ login: nsecEncode(key), storageKey, malformedKey, malformedValue }
	);
	await page.goto('/preferences');

	const running = 'The remote signer is running in this tab.';
	const waiting = 'Waiting for the other tab to release the remote signer.';
	await expect(
		signerSettings(page).getByRole('button', { name: 'Enable', exact: true })
	).toBeVisible();
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	expect(await page.evaluate(() => localStorage.getItem('nostter:remote-signer:secret'))).toBe(
		'"legacy-secret"'
	);
	expect(await readAccountSessions(page)).toEqual([]);
	expect(await page.evaluate(() => typeof globalThis.DisposableStack)).toBe('undefined');
	await signerSettings(page).getByRole('button', { name: 'Enable', exact: true }).click();
	await expect(page.getByText(running, { exact: true })).toBeVisible();
	expect(await readAccountSessions(page)).toEqual([{ pubkey, sessionCount: 0 }]);
	expect(
		await page.evaluate(() => localStorage.getItem('nostter:remote-signer:secret'))
	).toBeNull();

	const copy = page.getByRole('button', { name: 'Copy Bunker URL' });
	await copy.click();
	await expect(copy).toBeDisabled();
	const bunkerUrl = await page.evaluate(() => navigator.clipboard.readText());
	const bunker = await parseBunkerInput(bunkerUrl);
	expect(bunker?.relays).toEqual([relay]);
	expect(bunker?.pubkey === pubkey).toBe(false);
	const clientKey = generateSecretKey();
	const client = BunkerSigner.fromBunker(clientKey, {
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

		const clients = page.getByRole('listitem').filter({
			has: page.getByText('Unknown client', { exact: true })
		});
		await expect(clients.getByText('Unknown client', { exact: true })).toBeVisible();
		await clients.getByRole('button', { name: 'Actions for Unknown client' }).click();
		await page.getByRole('menuitem', { name: 'Edit label' }).click();
		const dialog = page.getByRole('dialog', { name: 'Edit label' });
		await dialog.getByRole('textbox', { name: 'Label' }).fill('My phone');
		await dialog.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(clients.getByText('My phone', { exact: true })).toBeVisible();
		const secondKey = generateSecretKey();
		const invitation = createNostrConnectURI({
			clientPubkey: getPublicKey(secondKey),
			relays: [e2eRelayUrl],
			secret: crypto.randomUUID(),
			name: 'Example client',
			url: 'https://client.example/path',
			image: 'https://client.example/icon.png'
		});
		const input = signerSettings(page).getByRole('textbox', { name: 'Nostr Connect URL' });
		const connect = signerSettings(page).getByRole('button', { name: 'Connect', exact: true });
		await expect(connect).toBeDisabled();
		await input.fill('nostrconnect://invalid');
		await expect(connect).toBeDisabled();
		await input.fill(`  ${invitation}  `);

		const pool = new SimplePool();
		await pool.ensureRelay(e2eRelayUrl);
		try {
			const [secondClient] = await Promise.all([
				BunkerSigner.fromURI(secondKey, invitation, { pool, skipSwitchRelays: true }, 5000),
				connect.click()
			]);
			await expect(input).toHaveValue('');
			const secondSigned = await secondClient.signEvent({
				kind: 1,
				content: 'client-initiated connection',
				created_at: 0,
				tags: []
			});
			expect(secondSigned.pubkey).toBe(pubkey);
			expect(verifyEvent({ ...secondSigned })).toBe(true);
			const secondRow = page.getByRole('listitem').filter({
				has: page.getByRole('button', { name: 'Actions for Example client' })
			});
			await expect(secondRow.getByText('Example client', { exact: true })).toBeVisible();
			await expect(secondRow.getByText('client.example', { exact: true })).toBeVisible();
			await expect(secondRow.locator('img')).toBeHidden();
			await expect(secondRow.locator('svg.tabler-icon-app-window')).toBeVisible();
			await secondRow.getByRole('button', { name: 'Actions for Example client' }).click();
			await page.getByRole('menuitem', { name: 'Revoke access' }).click();
			await expect(secondRow).toHaveCount(0);
			await expect(clients).toBeVisible();
			await expect(secondClient.ping()).rejects.toEqual('Unauthorized.');
		} finally {
			pool.destroy();
		}

		const other = await context.newPage();
		await other.goto('/preferences');
		await expect(other.getByText(waiting, { exact: true })).toBeVisible();
		await expect(other.getByRole('button', { name: 'Copy Bunker URL' })).toHaveCount(0);
		await expect(other.getByRole('heading', { name: 'Authorized clients' })).toHaveCount(0);
		const storage = other
			.getByRole('heading', { name: 'Local storage' })
			.locator('..')
			.locator('code');
		const displayed = JSON.parse((await storage.textContent())!);
		expect(displayed[storageKey]).toBeUndefined();
		expect(displayed[malformedKey]).toBeUndefined();
		expect(displayed['nostter:login']).toBe('nsec1***');
		expect(displayed['nostter:remote-signer:secret']).toBeUndefined();
		expect(displayed['nostter:remote-signer:client-pubkey']).toBeUndefined();
		expect(await readAccountSessions(other)).toEqual([{ pubkey, sessionCount: 1 }]);

		await page.reload();
		await expect(other.getByText(running, { exact: true })).toBeVisible();
		await expect(page.getByText(waiting, { exact: true })).toBeVisible();
		await expect(other.getByRole('button', { name: 'Actions for My phone' })).toBeVisible();
		await expect(other.getByRole('button', { name: 'Actions for Example client' })).toHaveCount(
			0
		);
		await other.getByRole('button', { name: 'Actions for My phone' }).click();
		await other.getByRole('menuitem', { name: 'Edit label' }).click();
		const restoredDialog = other.getByRole('dialog', { name: 'Edit label' });
		await expect(restoredDialog.getByRole('textbox', { name: 'Label' })).toHaveValue(
			'My phone'
		);
		await restoredDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Authorized clients' })).toHaveCount(0);
		await client.ping();

		await context.route('**/account-writes-test', (route) => route.fulfill({ body: '' }));
		const observer = await context.newPage();
		await observer.goto('/account-writes-test');
		const beforeDisable = await accountWrites(page);
		const beforeRevoke = await accountWrites(other);
		await withBlockedAccountWrites(observer, async () => {
			await signerSettings(page)
				.getByRole('button', { name: 'Disable', exact: true })
				.click();
			await expect
				.poll(async () => (await accountWrites(page)).requested)
				.toBe(beforeDisable.requested + 1);
			expect(await client.sendRequest('logout', [])).toBe('ack');
			await expect
				.poll(async () => (await accountWrites(other)).requested)
				.toBe(beforeRevoke.requested + 1);
		});
		await expect(
			signerSettings(other).getByRole('button', { name: 'Enable', exact: true })
		).toBeVisible();
		expect(await readAccountSessions(observer)).toEqual([]);

		const beforeFirstEnable = await accountWrites(other);
		const beforeSecondEnable = await accountWrites(page);
		await withBlockedAccountWrites(observer, async () => {
			await signerSettings(other)
				.getByRole('button', { name: 'Enable', exact: true })
				.click();
			await signerSettings(page).getByRole('button', { name: 'Enable', exact: true }).click();
			await expect
				.poll(async () => (await accountWrites(other)).requested)
				.toBe(beforeFirstEnable.requested + 1);
			await expect
				.poll(async () => (await accountWrites(page)).requested)
				.toBe(beforeSecondEnable.requested + 1);
		});
		expect(await readAccountSessions(observer)).toEqual([{ pubkey, sessionCount: 0 }]);
		const firstWrites =
			(await accountWrites(other)).recordsWritten - beforeFirstEnable.recordsWritten;
		const secondWrites =
			(await accountWrites(page)).recordsWritten - beforeSecondEnable.recordsWritten;
		expect(firstWrites + secondWrites).toBe(1);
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
		const beforeLogout = await accountWrites(waitingTab);
		const beforePair = await accountWrites(owner);
		const replacementClient = BunkerSigner.fromBunker(generateSecretKey(), {
			...replacement!,
			relays: [e2eRelayUrl]
		});
		try {
			await withBlockedAccountWrites(observer, async () => {
				await waitingTab.getByRole('button', { name: 'Logout', exact: true }).click();
				await expect
					.poll(async () => (await accountWrites(waitingTab)).requested)
					.toBe(beforeLogout.requested + 1);
				await replacementClient.connect();
				await expect
					.poll(async () => (await accountWrites(owner)).requested)
					.toBe(beforePair.requested + 1);
			});
		} finally {
			await replacementClient.close();
		}
		await expect(
			signerSettings(owner).getByRole('button', { name: 'Enable', exact: true })
		).toBeVisible();
		expect(await readAccountSessions(observer)).toEqual([]);
	} finally {
		await client.close();
	}
});
