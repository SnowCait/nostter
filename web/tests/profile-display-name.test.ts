import { expect, test, type Locator } from '@playwright/test';
import {
	finalizeEvent,
	generateSecretKey,
	kinds,
	matchFilters,
	nip19,
	type Filter
} from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

test('wraps the full profile name in details and truncates the first nonempty line elsewhere', async ({
	page,
	context
}) => {
	const key = generateSecretKey();
	const firstLine = 'Public name' + '　'.repeat(48) + 'End of name';
	const userName = 'public_username'.repeat(3);
	const displayName = `\n${firstLine}\nSecond line`;
	const metadata = finalizeEvent(
		{
			kind: kinds.Metadata,
			created_at: Math.floor(Date.now() / 1000),
			tags: [],
			content: JSON.stringify({ display_name: displayName, name: userName })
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
	const originalPost = finalizeEvent(
		{
			kind: kinds.ShortTextNote,
			created_at: post.created_at - 1,
			tags: [],
			content: 'Original reposted note'
		},
		generateSecretKey()
	);
	const repost = finalizeEvent(
		{
			kind: kinds.Repost,
			created_at: post.created_at,
			tags: [
				['e', originalPost.id, e2eRelayUrl],
				['p', originalPost.pubkey]
			],
			content: JSON.stringify(originalPost)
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
				for (const event of [metadata, post, originalPost, repost]) {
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
	const article = page.getByRole('article').filter({ hasText: 'Profile display name test' });
	const repostHeader = page
		.getByRole('article')
		.filter({ has: page.getByText('by', { exact: true }) });
	const headerName = header.locator('.profile-title > span');
	const detailsName = details.locator(':scope > span').first();
	const postName = article.locator('.user .display_name > span');
	const repostName = repostHeader.locator('.profile-name .display_name > span');

	for (const viewport of [
		{ width: 1280, height: 800 },
		{ width: 393, height: 851 }
	]) {
		await page.setViewportSize(viewport);
		await expect(headerName).toHaveText(firstLine);
		await expect.poll(() => detailsName.textContent()).toBe(displayName);
		await expect
			.poll(() =>
				detailsName.evaluate((element) => {
					const bounds = element.getBoundingClientRect();
					const range = document.createRange();
					range.selectNodeContents(element);
					const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
					return (
						rects.some((rect) => rect.top > rects[0].top + 1) &&
						rects.every(
							(rect) => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1
						) &&
						element.scrollHeight <= element.clientHeight + 1
					);
				})
			)
			.toBe(true);
		await expectCompactName(headerName);

		await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
		await expect(postName).toHaveText(firstLine);
		await expect(repostName).toHaveText(firstLine);
		await expectCompactName(postName);
		await expectCompactName(repostName);
	}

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
	await expect(page.locator('.user-name')).toHaveText('@' + userName);
	await expect(article.locator('.user .name')).toHaveText('@' + userName);
	await expect(repostHeader.locator('.profile-name .name')).toHaveText('@' + userName);
	for (const name of [postName, repostName]) {
		await expect
			.poll(() => name.evaluate((element) => element.scrollWidth <= element.clientWidth + 1))
			.toBe(true);
	}
	await expectCompactName(article.locator('.user .name'));
	await expectCompactName(repostHeader.locator('.profile-name .name'));
});

async function expectCompactName(name: Locator) {
	await expect(name).toHaveCSS('text-overflow', 'ellipsis');
	await expect(name).toHaveCSS('overflow-x', 'hidden');
	await expect
		.poll(() =>
			name.evaluate(
				(element) =>
					element.clientWidth > 0 &&
					element.scrollWidth > element.clientWidth &&
					element.scrollHeight <= element.clientHeight + 1
			)
		)
		.toBe(true);
}
