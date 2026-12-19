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

const keys = Array.from({ length: 30 }, (_, index) => new Uint8Array(32).fill(index + 1));
const createdAt = 1735689600;
const picture = 'https://profile-images.example/avatar.svg';
const emojiUrl = 'https://profile-images.example/emoji.svg';
const longReaction = '😀'.repeat(200);
const invoice =
	'lnbc20u1p3y0x3hpp5743k2g0fsqqxj7n8qzuhns5gmkk4djeejk3wkp64ppevgekvc0jsdqcve5kzar2v9nr5gpqd4hkuetesp5ez2g297jduwc20t6lmqlsg3man0vf2jfd8ar9fh8fhn2g8yttfkqxqy9gcqcqzys9qrsgqrzjqtx3k77yrrav9hye7zar2rtqlfkytl094dsp0ms5majzth6gt7ca6uhdkxl983uywgqqqqlgqqqvx5qqjqrzjqd98kxkpyw0l9tyy8r8q57k7zpy9zjmh6sez752wj6gcumqnj3yxzhdsmg6qq56utgqqqqqqqqqqqeqqjq7jd56882gtxhrjm03c93aacyfy306m4fq0tskf83c0nmet8zc2lxyyg3saz8x6vwcp26xnrlagf9semau3qm2glysp7sv95693fphvsp54l567';
const invoice1000 = invoice.replace('lnbc20u', 'lnbc10u').replace(/54l567$/, 'x6ks8f');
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
			['emoji', 'example', emojiUrl]
		],
		content: ''
	},
	keys[0]
);

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

for (const count of [0, 2, 30]) {
	test(`thread activity with ${count} reactors`, async ({ page, context }, testInfo) => {
		const reactors = keys.slice(0, count);
		const metadata = keys.map((key, index) =>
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
						{ content: emojiUrl, key: keys[0], tags: [] as string[][] },
						{
							content: ':example:',
							key: keys[0],
							tags: [['emoji', 'example', emojiUrl, address]]
						}
					]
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
		const zaps = count
			? [undefined, invoice1000, invoice].map((bolt11, index) => {
					const request = finalizeEvent(
						{
							kind: 9734,
							created_at: createdAt + index,
							tags: [['e', note.id]],
							content: `Zap comment ${index}`
						},
						keys[index]
					);
					return finalizeEvent(
						{
							kind: 9735,
							created_at: createdAt + index,
							tags: [
								['e', note.id],
								['description', JSON.stringify(request)],
								...(bolt11 ? [['bolt11', bolt11]] : [])
							],
							content: ''
						},
						keys[5]
					);
				})
			: [];
		const reply = finalizeEvent(
			{
				kind: 1,
				created_at: createdAt + 100,
				tags: [['e', note.id]],
				content: 'A reply in the thread.'
			},
			keys[1]
		);
		const sent: Event[] = [];
		await context.route('https://**/*', (route) =>
			[picture, emojiUrl].includes(route.request().url())
				? route.fulfill({
						path: resolve('tests/screenshots/fixtures/avatar.svg'),
						contentType: 'image/svg+xml'
					})
				: route.abort()
		);
		await context.routeWebSocket('wss://**', (socket) => socket.close());
		await context.routeWebSocket(e2eRelayUrl, (socket) => {
			socket.onMessage((message) => {
				const [type, id, ...filters] = JSON.parse(message.toString()) as [
					string,
					string,
					...Filter[]
				];
				if (type === 'REQ') {
					for (const event of [
						note,
						...metadata,
						...reactions,
						...reposts,
						...zaps,
						reply,
						emojiSet
					]) {
						if (matchFilters(filters, event)) {
							socket.send(JSON.stringify(['EVENT', id, event]));
						}
					}
					socket.send(JSON.stringify(['EOSE', id]));
				} else if (type === 'EVENT') {
					const event = id as unknown as Event;
					sent.push(event);
					socket.send(JSON.stringify(['OK', event.id, true, '']));
				}
			});
		});
		await page.addInitScript(
			(login) => localStorage.setItem('nostter:login', login),
			nip19.nsecEncode(keys[0])
		);
		await page.goto(`/${nip19.noteEncode(note.id)}`);
		await page.getByRole('button', { name: 'OK', exact: true }).click();
		await expect(page.getByText('A reply in the thread.').first()).toBeVisible();
		const activity = page.locator('.thread-activity');
		const links = page.locator('.thread-links');
		await expect(links.getByRole('link', { name: 'Previous and next notes' })).toBeVisible();
		await expect(links.getByRole('link', { name: 'Quotes' })).toBeVisible();
		await expect(links.getByRole('link', { name: 'Quotes' })).toHaveAttribute(
			'href',
			`/${nip19.noteEncode(note.id)}/quotes`
		);
		if (!count) {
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
		await expect(links.getByRole('link', { name: 'Notes after reposts' })).toBeVisible();
		await expect(links.getByRole('link', { name: 'Notes after reposts' })).toHaveAttribute(
			'href',
			`/${nip19.noteEncode(note.id)}/reposts/after`
		);
		const repost = activity.getByRole('button', { name: 'Reposts: 2' });
		const long = activity.getByRole('button', { name: `Reactions: ${longReaction}, ${count}` });
		const regular = activity.getByRole('button', { name: `Reactions: 👍, ${count}` });
		const custom = activity.getByRole('button', { name: 'Reactions: example, 1' });
		const zap = activity.getByRole('button', { name: 'Zaps: 3,000 sats' });
		await expect(long.locator('.count')).toHaveText(String(count));
		await expect(regular).toBeVisible();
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
			`/${nip19.npubEncode(getPublicKey(keys[0]))}`
		);
		await dialog.getByRole('button', { name: 'Close' }).click();
		if (count === 2) {
			await repost.click();
			await dialog.getByRole('link').first().click();
			await expect(page).toHaveURL(`/${nip19.npubEncode(getPublicKey(keys[0]))}`);
			await page.goBack();
			await expect(long).toBeVisible();
		}
		await long.click();
		dialog = page.getByRole('dialog');
		await expect(dialog.locator('.activity-users li')).toHaveCount(count);
		await expect(dialog.getByText('reactor-0', { exact: true })).toBeVisible();
		if (count === 30) {
			expect(
				await dialog
					.locator('.activity-users')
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
		await zap.click();
		dialog = page.getByRole('dialog');
		await expect(dialog.getByText('3,000 sats · 3 zaps')).toBeVisible();
		await expect(dialog.locator('.activity-users li')).toHaveCount(3);
		await expect(dialog.locator('.activity-users li').nth(0)).toContainText('Unknown amount');
		await expect(dialog.locator('.activity-users li').nth(1)).toContainText('2,000 sats');
		await expect(dialog.locator('.activity-users li').nth(2)).toContainText('1,000 sats');
		await expect(dialog.locator('.activity-users li').nth(0)).toContainText('reactor-0');
		await expect(dialog.locator('.activity-users li').nth(1)).toContainText('reactor-2');
		await expect(dialog.locator('.activity-users li').nth(2)).toContainText('reactor-1');
		await expect(dialog.locator('.activity-users li').nth(0)).toContainText('Zap comment 0');
		await expect(dialog.locator('.activity-users li').nth(1)).toContainText('Zap comment 2');
		await page.screenshot({
			path: resolve(
				testInfo.project.outputDir,
				'ui-screenshots',
				'thread',
				`activity-zaps.${screen}.png`
			),
			animations: 'disabled'
		});
		await dialog.getByRole('button', { name: 'Close' }).click();
		await custom.click();
		dialog = page.getByRole('dialog');
		await dialog
			.getByRole('button')
			.filter({ has: page.getByAltText('example') })
			.click();
		await expect(dialog.getByText('Example set')).toBeVisible();
		await dialog.getByRole('button', { name: 'React with the same emoji' }).click();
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
	});
}
