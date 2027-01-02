import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import {
	finalizeEvent,
	getPublicKey,
	kinds,
	matchFilters,
	nip19,
	type Event,
	type Filter
} from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';
import { expectImageReady } from './image-ready';

type RelayMessage = ['REQ', string, ...Filter[]] | ['EVENT', Event] | ['CLOSE', string];

const keys = Array.from({ length: 30 }, (_, index) => new Uint8Array(32).fill(index + 1));
const createdAt = 1735689600;
const picture = 'https://profile-images.example/avatar.svg';
const emojiUrl = 'https://profile-images.example/emoji.svg';
const missingEmojiUrl = 'https://profile-images.example/missing.svg';
const longReaction = '😀'.repeat(200);
const invoice =
	'lnbc20u1p3y0x3hpp5743k2g0fsqqxj7n8qzuhns5gmkk4djeejk3wkp64ppevgekvc0jsdqcve5kzar2v9nr5gpqd4hkuetesp5ez2g297jduwc20t6lmqlsg3man0vf2jfd8ar9fh8fhn2g8yttfkqxqy9gcqcqzys9qrsgqrzjqtx3k77yrrav9hye7zar2rtqlfkytl094dsp0ms5majzth6gt7ca6uhdkxl983uywgqqqqlgqqqvx5qqjqrzjqd98kxkpyw0l9tyy8r8q57k7zpy9zjmh6sez752wj6gcumqnj3yxzhdsmg6qq56utgqqqqqqqqqqqeqqjq7jd56882gtxhrjm03c93aacyfy306m4fq0tskf83c0nmet8zc2lxyyg3saz8x6vwcp26xnrlagf9semau3qm2glysp7sv95693fphvsp54l567';
const invoice1000 = invoice.replace('lnbc20u', 'lnbc10u').replace(/54l567$/, 'x6ks8f');
const invoiceWithoutAmount = invoice.replace('lnbc20u', 'lnbc').replace(/54l567$/, 'p9vfs9');
const note = finalizeEvent(
	{ kind: 1, created_at: createdAt, tags: [], content: 'A thread with reactions.' },
	keys[0]
);
const address = `30030:${getPublicKey(keys[0])}:set`;
const emojiSet = finalizeEvent(
	{
		kind: 30030,
		created_at: createdAt,
		tags: [
			['d', 'set'],
			['title', 'Example set'],
			['emoji', 'example', emojiUrl],
			...Array.from({ length: 50 }, (_, i) => ['emoji', `extra${i}`, emojiUrl])
		],
		content: ''
	},
	keys[0]
);

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

// Only the reported failing scenario needs a trace of the reply's delivery.
const diagnosticTest = test.extend({ trace: 'retain-on-failure' });

for (const count of [0, 2, 30]) {
	const captureDiagnostics = count === 30;
	const threadTest = captureDiagnostics ? diagnosticTest : test;
	threadTest(`thread activity with ${count} reactors`, async ({ page, context }, testInfo) => {
		const reactors = keys.slice(0, count);
		const metadata = keys
			.filter((_, index) => count !== 2 || index !== 29)
			.map((key, index) =>
				finalizeEvent(
					{
						kind: kinds.Metadata,
						created_at: createdAt,
						tags: [],
						content: JSON.stringify({ name: `reactor-${index}`, picture })
					},
					key
				)
			);
		const reactions = [
			...reactors.map((key) => ({ content: longReaction, key, tags: [] as string[][] })),
			...reactors.map((key) => ({ content: '👍', key, tags: [] as string[][] })),
			...(count
				? [
						{ content: '+', key: keys[0], tags: [] as string[][] },
						{ content: '', key: keys[0], tags: [] as string[][] },
						{ content: '👍', key: keys[0], tags: [] as string[][] },
						{ content: '-', key: keys[0], tags: [] as string[][] },
						{ content: ':noset:', key: keys[0], tags: [['emoji', 'noset', picture]] },
						{
							content: ':missing:',
							key: keys[0],
							tags: [
								[
									'emoji',
									'missing',
									missingEmojiUrl,
									`30030:${getPublicKey(keys[0])}:missing`
								]
							]
						},
						{ content: emojiUrl, key: keys[0], tags: [] as string[][] },
						{
							content: ':example:',
							key: keys[0],
							tags: [['emoji', 'example', emojiUrl, address]]
						}
					]
				: []),
			...(count === 30
				? reactors.slice(1).map((key) => ({
						content: ':example:',
						key,
						tags: [['emoji', 'example', emojiUrl, address]]
					}))
				: [])
		].map(({ content, key, tags }, index) =>
			finalizeEvent(
				{
					kind: 7,
					created_at: createdAt + index + 1,
					tags: [['e', note.id], ...tags],
					content
				},
				key
			)
		);
		const reposts = count
			? keys.slice(0, 2).map((key, index) =>
					finalizeEvent(
						{
							kind: 6,
							created_at: createdAt + index,
							tags: [['e', note.id]],
							content: ''
						},
						key
					)
				)
			: [];
		const zaps = (
			count
				? [
						undefined,
						invoice1000,
						invoice,
						invoice,
						invoiceWithoutAmount,
						null,
						'',
						'invalid invoice'
					]
				: [undefined, null, '', 'invalid invoice']
		).map((bolt11, index) => {
			const request = finalizeEvent(
				{
					kind: 9734,
					created_at: createdAt + index,
					tags: [['e', note.id]],
					content: `Zap comment ${index}`
				},
				keys[index]
			);
			if (index === 4) {
				request.pubkey = 'invalid';
			}
			return finalizeEvent(
				{
					kind: 9735,
					created_at: createdAt + index,
					tags: [
						['e', note.id],
						...(index === 1 ? [['description']] : []),
						['description', JSON.stringify(request)],
						...(bolt11 === null
							? [['bolt11']]
							: bolt11 === undefined
								? []
								: [['bolt11', bolt11]])
					],
					content: ''
				},
				keys[5]
			);
		});
		for (const [index, descriptionTags] of [
			[],
			[['description']],
			[['description', 'invalid']]
		].entries()) {
			zaps.push(
				finalizeEvent(
					{
						kind: 9735,
						created_at: createdAt + 200 + index,
						tags: [['e', note.id], ['bolt11', invoice], ...descriptionTags],
						content: ''
					},
					keys[0]
				)
			);
		}
		const reply = finalizeEvent(
			{
				kind: 1,
				created_at: createdAt + 100,
				tags: [
					['e', note.id],
					['emoji', 'example', emojiUrl, address]
				],
				content: 'A reply in the thread. :example:'
			},
			keys[1]
		);
		const sent: Event[] = [];
		let deliverReaction: ((event: Event) => void) | undefined;
		let missingSetRequested = false;
		let accountReady = Promise.withResolvers<void>();
		const startedAt = performance.now();
		const relayDiagnostics: Record<string, string | number>[] = [];
		function record(event: string, details: Record<string, string | number> = {}) {
			if (captureDiagnostics) {
				relayDiagnostics.push({
					elapsedMs: performance.now() - startedAt,
					event,
					...details
				});
			}
		}
		let nextSocketId = 0;

		await context.route('https://**/*', (route) =>
			[picture, emojiUrl, missingEmojiUrl].includes(route.request().url())
				? route.fulfill({
						path: resolve('tests/screenshots/fixtures/avatar.svg'),
						contentType: 'image/svg+xml'
					})
				: route.abort()
		);
		await context.routeWebSocket('wss://**', (socket) => socket.close());
		await context.routeWebSocket(e2eRelayUrl, (socket) => {
			const socketId = ++nextSocketId;
			const relatedRequests = new Set<string>();
			socket.onMessage(async (message) => {
				const parsed = JSON.parse(message.toString()) as RelayMessage;
				if (parsed[0] === 'REQ') {
					const [, id, ...filters] = parsed;
					if (
						filters.some(
							(filter) =>
								filter.kinds?.includes(7) &&
								filter.authors?.includes(getPublicKey(keys[0])) &&
								filter.since !== undefined
						)
					) {
						record('accountReady REQ', { socketId, id });
						accountReady.resolve();
					}
					if (filters.some((filter) => filter['#d']?.includes('missing'))) {
						missingSetRequested = true;
					}
					const related = filters.some(
						(filter) => filter.kinds?.includes(9735) && filter['#e']?.includes(note.id)
					);
					if (related) {
						if (captureDiagnostics) {
							relatedRequests.add(id);
						}
						record('related REQ', { socketId, id });
						// Related events request the signed-in user's reactions when received.
						await accountReady.promise;
						record('accountReady released related REQ', { socketId, id });
						deliverReaction = (event) =>
							socket.send(JSON.stringify(['EVENT', id, event]));
					}
					for (const event of [
						note,
						...metadata,
						...reactions,
						...reposts,
						...zaps,
						reply,
						emojiSet,
						...sent
					]) {
						if (matchFilters(filters, event)) {
							socket.send(JSON.stringify(['EVENT', id, event]));
							if (event.id === reply.id) {
								record('sent reply EVENT', { socketId, id });
							}
						}
					}
					if (!related || count !== 2) {
						socket.send(JSON.stringify(['EOSE', id]));
						if (related) {
							record('sent related EOSE', { socketId, id });
						}
					}
				} else if (parsed[0] === 'CLOSE' && relatedRequests.has(parsed[1])) {
					record('related CLOSE', { socketId, id: parsed[1] });
				} else if (parsed[0] === 'EVENT') {
					const event = parsed[1];
					sent.push(event);
					socket.send(JSON.stringify(['OK', event.id, true, '']));
				}
			});
		});
		await page.addInitScript(
			(login) => localStorage.setItem('nostter:login', login),
			nip19.nsecEncode(keys[0])
		);
		if (captureDiagnostics) {
			page.on('console', (message) => {
				if (message.text().startsWith('[thread kind 1]')) {
					record('reply reached thread subscriber');
				}
			});
			page.on('pageerror', (error) => record('page error', { message: error.message }));
		}
		try {
			await page.goto(`/${nip19.noteEncode(note.id)}`);
			await page.getByRole('button', { name: 'OK', exact: true }).click();
			record('waiting for reply');
			await expect(page.getByText('A reply in the thread.').first()).toBeVisible();
		} catch (error) {
			if (captureDiagnostics) {
				// The retained trace includes the body of this attachment.
				await testInfo.attach('thread relay diagnostics', {
					body: JSON.stringify(relayDiagnostics, null, 2),
					contentType: 'application/json'
				});
			}
			throw error;
		}
		await expect(
			page.locator('.focused-post').getByText('reactor-0', { exact: true }).first()
		).toBeVisible();
		await expectImageReady(page.locator('.focused-post img').first());
		const replyArticle = page
			.getByRole('article')
			.filter({ hasText: 'A reply in the thread.' })
			.first();
		await expect(replyArticle.getByText('reactor-1', { exact: true }).first()).toBeVisible();
		await expectImageReady(replyArticle.locator('img').first());
		await expectImageReady(replyArticle.getByAltText('example').first());
		const activity = page.locator('.thread-activity');
		const links = page.locator('.thread-links');
		await expect(links.getByRole('link', { name: 'Previous and next notes' })).toBeVisible();
		await expect(links.getByRole('link', { name: 'Quotes' })).toBeVisible();
		await expect(links.getByRole('link', { name: 'Quotes' })).toHaveAttribute(
			'href',
			`/${nip19.noteEncode(note.id)}/quotes`
		);
		const postRepost = page.locator('.focused-post button:has(.tabler-icon-repeat)');
		if (!count) {
			await expect(postRepost).not.toHaveClass(/\breposted\b/);
			await expect(
				page.locator(
					'.focused-post .reaction > button:not(.display-none) .tabler-icon-heart'
				)
			).toBeVisible();
			await expect(activity).toHaveCount(0);
			await expect(links.getByRole('link', { name: 'Notes after reposts' })).toHaveCount(0);
			const screen = testInfo.project.name.slice('screenshots-'.length);
			await page.screenshot({
				path: resolve(
					testInfo.project.outputDir,
					'ui-screenshots',
					'thread',
					`activity-empty.${screen}.png`
				),
				animations: 'disabled'
			});
			return;
		}
		const reactedHeart = page.locator(
			'.focused-post .reaction > button:not(.display-none) .tabler-icon-heart-filled'
		);
		await expect(reactedHeart).toBeVisible();
		await expect(postRepost).toHaveClass(/\breposted\b/);
		await expect(links.getByRole('link', { name: 'Notes after reposts' })).toBeVisible();
		await expect(links.getByRole('link', { name: 'Notes after reposts' })).toHaveAttribute(
			'href',
			`/${nip19.noteEncode(note.id)}/reposts/after`
		);
		const repost = activity.getByRole('button', { name: 'Reposts: 2' });
		const long = activity.getByRole('button', { name: `Reactions: ${longReaction}, ${count}` });
		const regular = activity.getByRole('button', { name: `Reactions: 👍, ${count}` });
		const custom = activity.getByRole('button', {
			name: `Reactions: example, ${count === 30 ? 30 : 1}`
		});
		const zap = activity.getByRole('button', { name: 'Zaps: 5,000 sats' });
		await expect(long.locator('.count')).toHaveText(String(count));
		await expect(regular).toBeVisible();
		await expect(custom).toBeVisible();
		await expectImageReady(custom.getByAltText('example'));
		await expect(
			activity.getByRole('button', { name: `Reactions: ${emojiUrl}, 1` })
		).toBeVisible();
		await expect(zap).toBeVisible();
		expect(
			await long
				.locator('.reaction-text')
				.evaluate(
					(el) =>
						el.scrollWidth > el.clientWidth &&
						getComputedStyle(el).textOverflow === 'ellipsis'
				)
		).toBe(true);
		expect(
			await activity.evaluate(
				(el) =>
					el.scrollWidth <= el.clientWidth &&
					[...el.querySelectorAll('button')].some(
						(button) => button.offsetTop > el.querySelector('button')!.offsetTop
					)
			)
		).toBe(true);
		const screen = testInfo.project.name.slice('screenshots-'.length);
		await page.screenshot({
			path: resolve(
				testInfo.project.outputDir,
				'ui-screenshots',
				'thread',
				`activity-${count}.${screen}.png`
			),
			animations: 'disabled',
			fullPage: true
		});
		await repost.click();
		let dialog = page.getByRole('dialog');
		await expect(dialog.getByRole('heading', { name: 'Reposts' })).toBeVisible();
		await expect(dialog.locator('.activity-users li')).toHaveCount(2);
		await expect(dialog.locator('.activity-users li').nth(0)).toContainText('reactor-0');
		await expect(dialog.locator('.activity-users li').nth(1)).toContainText('reactor-1');
		await expect(dialog.getByRole('link').first()).toHaveAttribute(
			'href',
			`/${nip19.nprofileEncode({ pubkey: getPublicKey(keys[0]) })}`
		);
		await expectImageReady(dialog.locator('.activity-users img').first());
		await dialog.getByRole('button', { name: 'Close' }).click();
		if (count === 2) {
			await repost.click();
			await dialog.getByRole('link').first().click();
			await expect(page).toHaveURL(
				`/${nip19.nprofileEncode({ pubkey: getPublicKey(keys[0]) })}`
			);
			await page.goBack();
			await expect(long).toBeVisible();
			await expectImageReady(page.locator('.focused-post img').first());
			await expectImageReady(replyArticle.locator('img').first());
			await expectImageReady(replyArticle.getByAltText('example').first());
		}
		await long.click();
		dialog = page.getByRole('dialog');
		await expect(dialog.locator('.activity-users li')).toHaveCount(count);
		await expect
			.poll(() =>
				dialog
					.locator('.activity-users li')
					.evaluateAll((items) =>
						items.every((item) => item.textContent?.includes('reactor-'))
					)
			)
			.toBe(true);
		await expect(dialog.getByRole('heading', { name: 'Reactions', exact: true })).toBeVisible();
		await expect(dialog.getByText(`${count} people`, { exact: true })).toBeVisible();
		expect(
			await dialog.locator('.reaction-summary').evaluate((row) => {
				const detail = row.querySelector('.reaction-detail')!.getBoundingClientRect();
				const count = row.querySelector('.reaction-people')!.getBoundingClientRect();
				const button = row.querySelector('button')!.getBoundingClientRect();
				const overlap = (a: DOMRect, b: DOMRect) =>
					a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
				return (
					!overlap(detail, count) &&
					!overlap(detail, button) &&
					!overlap(count, button) &&
					button.right <= row.getBoundingClientRect().right
				);
			})
		).toBe(true);
		await expect(dialog.locator('.reaction-detail')).toHaveText(longReaction);
		await expect(dialog.getByRole('button', { name: 'Send the same reaction' })).toBeVisible();
		const longCloseOffset = await dialog
			.getByRole('button', { name: 'Close' })
			.evaluate(
				(button) =>
					button.getBoundingClientRect().top -
					button.closest('[role=dialog]')!.getBoundingClientRect().top
			);
		expect(
			await dialog.locator('.reaction-detail').evaluate((element) => {
				if (element.scrollHeight <= element.clientHeight) {
					return false;
				}
				element.scrollTop = element.scrollHeight;
				return element.scrollTop > 0 && element.scrollWidth <= element.clientWidth;
			})
		).toBe(true);
		await expect(dialog.getByText('reactor-0', { exact: true })).toBeVisible();
		if (count === 2) {
			await expect.poll(() => deliverReaction !== undefined).toBe(true);
			for (const index of [0, 1]) {
				const event = finalizeEvent(
					{
						kind: 7,
						created_at: createdAt - 2 + index,
						tags: [['e', note.id]],
						content: 'new reaction'
					},
					keys[29]
				);
				deliverReaction!(event);
			}
			await expect(
				activity.locator('.reaction-text').filter({ hasText: 'new reaction' })
			).toHaveCount(1);
			await expect(activity.locator('button.reaction').first()).toContainText('new reaction');
			await expect(dialog.locator('.reaction-detail')).toHaveText(longReaction);
			await expect(dialog.locator('.activity-users li')).toHaveCount(count);
		}
		if (count === 30) {
			expect(
				await dialog
					.locator('.dialog-body')
					.evaluate(
						(el) =>
							el.scrollHeight > el.clientHeight &&
							el.closest('[role=dialog]')!.getBoundingClientRect().height <=
								innerHeight
					)
			).toBe(true);
			await dialog.locator('.activity-users li').last().scrollIntoViewIfNeeded();
			await expect(dialog.getByText('reactor-29', { exact: true })).toBeVisible();
		}
		await expectImageReady(dialog.locator('.activity-users img').last());
		await expect
			.poll(() =>
				dialog
					.locator('.activity-users img')
					.evaluateAll(async (images: HTMLImageElement[]) => {
						const list = images[0]?.closest('.dialog-body')?.getBoundingClientRect();
						if (!list) {
							return false;
						}
						const visible = images.filter((image) => {
							const rect = image.getBoundingClientRect();
							return rect.bottom > list.top && rect.top < list.bottom;
						});
						if (!visible.every((image) => image.complete && image.naturalWidth > 0)) {
							return false;
						}
						await Promise.all(visible.map((image) => image.decode()));
						return true;
					})
			)
			.toBe(true);
		await page.screenshot({
			path: resolve(
				testInfo.project.outputDir,
				'ui-screenshots',
				'thread',
				`activity-dialog-${count}.${screen}.png`
			),
			animations: 'disabled'
		});
		await dialog.getByRole('button', { name: 'Close' }).click();
		for (const [type, label] of [
			['like', 'Like'],
			['dislike', 'Dislike']
		]) {
			await activity.getByRole('button', { name: `Reactions: ${label}, 1` }).click();
			await expect(
				page.getByRole('heading', { name: 'Reactions', exact: true })
			).toBeVisible();
			await expect(page.getByRole('dialog').getByRole('img', { name: label })).toBeVisible();
			await expect(
				page.getByRole('dialog').getByText('1 person', { exact: true })
			).toBeVisible();
			const closeOffset = await page
				.getByRole('dialog')
				.getByRole('button', { name: 'Close' })
				.evaluate(
					(button) =>
						button.getBoundingClientRect().top -
						button.closest('[role=dialog]')!.getBoundingClientRect().top
				);
			expect(Math.abs(closeOffset - longCloseOffset)).toBeLessThan(1);
			if (count === 2) {
				await page.screenshot({
					path: resolve(
						testInfo.project.outputDir,
						'ui-screenshots',
						'thread',
						`activity-${type}.${screen}.png`
					),
					animations: 'disabled'
				});
			}
			await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
		}
		await zap.click();
		dialog = page.getByRole('dialog');
		await expect(dialog.getByText('5,000 sats · 4 zaps')).toBeVisible();
		await expect(dialog.locator('.activity-users li')).toHaveCount(4);
		await expect(dialog.locator('.activity-users li').nth(0)).toContainText('Unknown amount');
		await expect(dialog.locator('.activity-users li').nth(0)).toContainText('Unknown user');
		await expect(dialog.locator('.activity-users li').nth(0).getByRole('link')).toHaveCount(0);
		await expect(dialog.locator('.activity-users li').nth(1)).toContainText('2,000 sats');
		await expect(dialog.locator('.activity-users li').nth(2)).toContainText('2,000 sats');
		await expect(dialog.locator('.activity-users li').nth(3)).toContainText('1,000 sats');
		await expect(dialog.locator('.activity-users li').nth(1)).toContainText('reactor-2');
		await expect(dialog.locator('.activity-users li').nth(2)).toContainText('reactor-3');
		await expect(dialog.locator('.activity-users li').nth(3)).toContainText('reactor-1');
		await expect(dialog.getByText('Zap comment 0')).toHaveCount(0);
		await expect(dialog.getByText('Zap comment 5')).toHaveCount(0);
		await expect(dialog.getByText('Zap comment 6')).toHaveCount(0);
		await expect(dialog.getByText('Zap comment 7')).toHaveCount(0);
		await expect(dialog.locator('.activity-users li').nth(0)).toContainText('Zap comment 4');
		await expect(dialog.locator('.activity-users li').nth(1)).toContainText('Zap comment 2');
		for (const image of await dialog.locator('.activity-users img').all()) {
			await expectImageReady(image);
		}
		if (count === 2) {
			await page.screenshot({
				path: resolve(
					testInfo.project.outputDir,
					'ui-screenshots',
					'thread',
					`activity-zaps.${screen}.png`
				),
				animations: 'disabled'
			});
		}
		await dialog.getByRole('button', { name: 'Close' }).click();
		await regular.click();
		dialog = page.getByRole('dialog');
		await expect(dialog.locator('.activity-users li')).toHaveCount(count);
		await expect(dialog.locator('.reaction-native')).toHaveCSS('font-size', '48px');
		await expect(dialog.locator('.activity-users li').first()).toContainText('2 times');
		await expect(dialog.locator('.activity-users li').nth(1)).not.toContainText('times');
		await expect(dialog.getByRole('button', { name: 'Send 👍', exact: true })).toHaveText(
			'Send 👍'
		);
		await dialog.getByRole('button', { name: 'Send 👍', exact: true }).click();
		await expect
			.poll(() => sent.some((event) => event.kind === 7 && event.content === '👍'))
			.toBe(true);
		await page.screenshot({
			path: resolve(
				testInfo.project.outputDir,
				'ui-screenshots',
				'thread',
				`activity-regular-${count}.${screen}.png`
			),
			animations: 'disabled'
		});
		await dialog.getByRole('button', { name: 'Close' }).click();
		await activity.getByRole('button', { name: 'Reactions: Like, 1' }).click();
		dialog = page.getByRole('dialog');
		await expect(dialog.locator('.activity-users li')).toHaveCount(1);
		await expect(dialog.locator('.activity-users li').first()).toContainText('2 times');
		await dialog.getByRole('button', { name: 'Send Like', exact: true }).click();
		await expect
			.poll(() => sent.some((event) => event.kind === 7 && event.content === '+'))
			.toBe(true);
		await dialog.getByRole('button', { name: 'Close' }).click();
		await activity.getByRole('button', { name: 'Reactions: noset, 1' }).click();
		dialog = page.getByRole('dialog');
		await expect(dialog.getByText(':noset:', { exact: true })).toBeVisible();
		await expect(dialog.locator('.emoji-set')).toHaveCount(0);
		await dialog.getByRole('button', { name: 'Close' }).click();
		await activity.getByRole('button', { name: 'Reactions: missing, 1' }).click();
		dialog = page.getByRole('dialog');
		await expect.poll(() => missingSetRequested).toBe(true);
		await expect(dialog.locator('.emoji-set')).toHaveCount(0);
		await dialog.getByRole('button', { name: 'Close' }).click();
		await custom.click();
		dialog = page.getByRole('dialog');
		await expect(dialog.getByText(':example:', { exact: true })).toBeVisible();
		await expect(dialog.locator('.reaction-image img')).toBeVisible();
		if (count === 2) {
			const viewport = page.viewportSize()!;
			await page.setViewportSize({ width: 220, height: viewport.height });
			await expect
				.poll(() =>
					dialog.locator('.reaction-summary').evaluate((row) => {
						const image = row.querySelector('.reaction-image')!.getBoundingClientRect();
						const shortcode = row
							.querySelector('.reaction-shortcode')!
							.getBoundingClientRect();
						const people = row
							.querySelector('.reaction-people')!
							.getBoundingClientRect();
						const button = row.querySelector('button')!.getBoundingClientRect();
						const bounds = row.getBoundingClientRect();
						const overlap = (a: DOMRect, b: DOMRect) =>
							a.left < b.right &&
							b.left < a.right &&
							a.top < b.bottom &&
							b.top < a.bottom;
						return (
							shortcode.bottom <= people.top &&
							!overlap(image, shortcode) &&
							!overlap(image, people) &&
							!overlap(image, button) &&
							!overlap(shortcode, button) &&
							!overlap(people, button) &&
							[image, shortcode, people, button].every(
								(rect) => rect.left >= bounds.left && rect.right <= bounds.right
							)
						);
					})
				)
				.toBe(true);
			const setButtons = dialog.locator('.emoji-set h1 .actions button');
			await expect(setButtons).toHaveCount(2);
			for (const button of await setButtons.all()) {
				await expect(button).toBeInViewport({ ratio: 1 });
			}
			await page.screenshot({
				path: resolve(
					testInfo.project.outputDir,
					'ui-screenshots',
					'thread',
					`activity-emoji-narrow.${screen}.png`
				),
				animations: 'disabled'
			});
			await page.setViewportSize(viewport);
		}

		await expect
			.poll(() =>
				dialog
					.locator('.reaction-image img')
					.evaluate((image) => image.getBoundingClientRect().height)
			)
			.toBe(48);
		await expect(dialog.locator('.activity-users li')).toHaveCount(count === 30 ? 30 : 1);
		await dialog.getByRole('button', { name: 'Send :example:', exact: true }).click();
		await expect
			.poll(() =>
				sent.some(
					(event) =>
						event.kind === 7 &&
						event.content === ':example:' &&
						event.tags.some((tag) => tag[0] === 'emoji' && tag[2] === emojiUrl)
				)
			)
			.toBe(true);
		await expect(dialog.getByText('Example set')).toBeVisible();
		await expect(dialog.locator('.emoji-set')).toHaveAttribute('open', '');
		await expectImageReady(dialog.locator('.activity-users img').first());
		await page.screenshot({
			path: resolve(
				testInfo.project.outputDir,
				'ui-screenshots',
				'thread',
				`activity-emoji-${count}.${screen}.png`
			),
			animations: 'disabled'
		});
		await dialog.getByText('Emoji set', { exact: true }).click();
		await expect(dialog.getByText('Example set')).not.toBeVisible();
		await expect(dialog.locator('.activity-users li').first()).toBeVisible();
		await dialog.getByText('Emoji set', { exact: true }).click();
		await expect(dialog.getByText('Example set')).toBeVisible();
		if (count === 2) {
			await dialog.getByRole('button', { name: 'Add to my emoji list' }).click();
			await expect(
				dialog.getByRole('button', { name: 'Remove from my emoji list' })
			).toBeVisible();
			await dialog.getByRole('button', { name: 'Close' }).click();
			await activity.getByRole('button', { name: 'Reactions: new reaction, 1' }).click();
			await expect(
				page.getByRole('dialog').getByRole('button', { name: 'Send the same reaction' })
			).toHaveText('Send the same reaction');
			await expect(page.getByRole('dialog').getByRole('link').first()).toHaveAttribute(
				'href',
				`/${nip19.npubEncode(getPublicKey(keys[29]))}`
			);
		}
		await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
		const replyEmoji = replyArticle
			.getByRole('button')
			.filter({ has: page.getByAltText('example') })
			.first();
		await replyEmoji.click();
		const emojiDialog = page.getByRole('dialog', { name: 'Emoji', exact: true });
		await expect(emojiDialog.getByText('Example set')).toBeVisible();
		if (count === 2) {
			await expect(emojiDialog.getByText(':example:', { exact: true })).toBeVisible();
			for (const image of await emojiDialog.locator('img').all()) {
				await expectImageReady(image);
			}
			await expect(
				emojiDialog.getByRole('button', { name: 'Send :example:', exact: true })
			).toBeVisible();
			await expect(emojiDialog.locator('.reaction-people')).toHaveCount(0);
			await expect(emojiDialog.locator('.activity-users')).toHaveCount(0);
			await expect
				.poll(() =>
					emojiDialog.evaluate((element) => {
						const { top, bottom } = element.getBoundingClientRect();
						return top >= 0 && bottom <= window.innerHeight;
					})
				)
				.toBe(true);
			await page.screenshot({
				path: resolve(
					testInfo.project.outputDir,
					'ui-screenshots',
					'thread',
					`activity-popup.${screen}.png`
				),
				animations: 'disabled'
			});
		}

		if (count === 2) {
			const addedAt = sent.findLast((event) => event.kind === 10030)!.created_at;
			await expect
				.poll(() => page.evaluate(() => Math.floor(Date.now() / 1000)))
				.toBeGreaterThan(addedAt);
			await emojiDialog.getByRole('button', { name: 'Remove from my emoji list' }).click();
			await expect(
				emojiDialog.getByRole('button', { name: 'Add to my emoji list' })
			).toBeVisible();
		}
		await emojiDialog.getByRole('button', { name: 'Close' }).click();
		await expect(emojiDialog).toBeHidden();
		if (count === 2) {
			const customReaction = reactions.find((event) => event.content === ':example:')!;
			await page.goto(`/${nip19.noteEncode(customReaction.id)}`);
			const reactionPost = page.locator('.focused-post');
			await reactionPost
				.getByRole('button')
				.filter({ has: page.getByAltText('example') })
				.first()
				.click();
			const reactionDialog = page.getByRole('dialog', { name: 'Reactions', exact: true });
			await expect(reactionDialog.getByText('Example set')).toBeVisible();
			const sentBefore = sent.filter(
				(event) => event.kind === 7 && event.content === ':example:'
			).length;
			await reactionDialog
				.getByRole('button', { name: 'Send :example:', exact: true })
				.click();
			await expect
				.poll(
					() =>
						sent.filter((event) => event.kind === 7 && event.content === ':example:')
							.length
				)
				.toBe(sentBefore + 1);
			await page.evaluate(() => localStorage.setItem('nostter:language', 'ja'));
			accountReady = Promise.withResolvers<void>();
			await page.goto(`/${nip19.noteEncode(note.id)}`);
			await expect(reactedHeart).toBeVisible();
			await expect(postRepost).toHaveClass(/\breposted\b/);
			await expect(
				page.locator('.focused-post').getByText('reactor-0', { exact: true }).first()
			).toBeVisible();
			await expectImageReady(page.locator('.focused-post img').first());
			await expect(
				replyArticle.getByText('reactor-1', { exact: true }).first()
			).toBeVisible();
			await expectImageReady(replyArticle.locator('img').first());
			await expectImageReady(replyArticle.getByAltText('example').first());
			await expect(
				page.getByRole('button', { name: 'リアクション: いいね, 1' })
			).toBeVisible();
			await expect(
				page.getByRole('button', { name: 'リアクション: いまいち, 1' })
			).toBeVisible();
			await page.getByRole('button', { name: 'リアクション: いいね, 1' }).click();
			await expect(
				page.getByRole('dialog').getByRole('button', { name: 'いいね を送る' })
			).toBeVisible();
			await expect(
				page.getByRole('dialog').getByText('reactor-0', { exact: true })
			).toBeVisible();
			await expectImageReady(page.getByRole('dialog').locator('.activity-users img').first());
			await page.screenshot({
				path: resolve(
					testInfo.project.outputDir,
					'ui-screenshots',
					'thread',
					`activity-like-ja.${screen}.png`
				),
				animations: 'disabled'
			});
			await page.getByRole('dialog').getByRole('button', { name: '閉じる' }).click();
			await page.getByRole('button', { name: 'リアクション: 👍, 2' }).click();
			await expect(
				page.getByRole('dialog').getByRole('button', { name: '👍 を送る' })
			).toHaveText('👍 を送る');
			await expect(
				page.getByRole('dialog').getByText('reactor-1', { exact: true })
			).toBeVisible();
			for (const image of await page
				.getByRole('dialog')
				.locator('.activity-users img')
				.all()) {
				await expectImageReady(image);
			}
			await page.screenshot({
				path: resolve(
					testInfo.project.outputDir,
					'ui-screenshots',
					'thread',
					`activity-regular-ja.${screen}.png`
				),
				animations: 'disabled'
			});
			await page.getByRole('dialog').getByRole('button', { name: '閉じる' }).click();
			await page.getByRole('button', { name: 'リアクション: example, 1' }).click();
			await expect(
				page.getByRole('dialog').getByRole('button', { name: ':example: を送る' })
			).toHaveText('を送る');
			await expectImageReady(page.getByRole('dialog').locator('.reaction-image img'));
			await expectImageReady(page.getByRole('dialog').locator('.activity-users img').first());
			await page.screenshot({
				path: resolve(
					testInfo.project.outputDir,
					'ui-screenshots',
					'thread',
					`activity-emoji-ja.${screen}.png`
				),
				animations: 'disabled'
			});
		}
	});
}
