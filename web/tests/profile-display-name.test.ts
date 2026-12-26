import { expect, test } from '@playwright/test';
import {
	finalizeEvent,
	generateSecretKey,
	kinds,
	matchFilters,
	nip19,
	type Filter
} from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

test('shows the full profile name in details and the first nonempty line elsewhere', async ({
	page,
	context
}) => {
	const key = generateSecretKey();
	const displayName = '\nPublic name\nSecond line';
	const metadata = finalizeEvent(
		{
			kind: kinds.Metadata,
			created_at: Math.floor(Date.now() / 1000),
			tags: [],
			content: JSON.stringify({ display_name: displayName })
		},
		key
	);
	const post = finalizeEvent(
		{
			kind: kinds.ShortTextNote,
			created_at: metadata.created_at - 1,
			tags: [],
			content: 'Profile display name test'
		},
		key
	);
	await context.route('https://**/*', (route) => route.abort());
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await context.routeWebSocket(e2eRelayUrl, (socket) => {
		socket.onMessage((message) => {
			const [type, id, ...filters] = JSON.parse(message.toString()) as [
				string,
				string,
				...Filter[]
			];
			if (type === 'REQ') {
				for (const event of [metadata, post]) {
					if (matchFilters(filters, event)) {
						socket.send(JSON.stringify(['EVENT', id, event]));
					}
				}
				socket.send(JSON.stringify(['EOSE', id]));
			}
		});
	});
	await page.goto('/' + nip19.npubEncode(metadata.pubkey));
	const header = page.getByRole('heading', { level: 1 });
	const details = page.locator('h2.display-name');
	const article = page.getByRole('article').filter({ hasText: post.content });
	await expect(header).toHaveText('Public name');
	await expect.poll(() => details.locator('span').first().textContent()).toBe(displayName);
	await expect(article.getByText('Public name', { exact: true })).toBeVisible();

	const nickname = '\nPrivate name\nPrivate second line';
	await page.evaluate(
		({ pubkey, nickname }) =>
			new Promise<void>((resolve, reject) => {
				const request = indexedDB.open('private-nicknames');
				request.onerror = () => reject(request.error);
				request.onsuccess = () => {
					const db = request.result;
					const transaction = db.transaction('nicknames', 'readwrite');
					transaction.objectStore('nicknames').put({ pubkey, nickname });
					transaction.oncomplete = () => {
						db.close();
						resolve();
					};
					transaction.onerror = () => reject(transaction.error);
				};
			}),
		{ pubkey: metadata.pubkey, nickname }
	);
	await page.reload();
	await expect(header).toHaveText('Private name');
	await expect.poll(() => details.locator('span').first().textContent()).toBe(nickname);
	await expect(article.getByText('Private name', { exact: true })).toBeVisible();
});
