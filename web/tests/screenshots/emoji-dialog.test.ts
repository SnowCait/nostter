import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { finalizeEvent, kinds, matchFilters, nip19, type Event, type Filter } from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';
import { expectSigningSession } from '../login-helpers';
import { expectImageReady } from './image-ready';

const author = new Uint8Array(32).fill(62);
const reactor = new Uint8Array(32).fill(63);
const createdAt = 1735689600;
const picture = 'https://profile-images.example/avatar.svg';
const about = 'Hello 🌱';
const note = finalizeEvent(
	{
		kind: kinds.ShortTextNote,
		created_at: createdAt,
		tags: [],
		content: 'Hello 👨‍👩‍👧‍👦👍🏽 world!'
	},
	author
);
const reaction = finalizeEvent(
	{
		kind: kinds.Reaction,
		created_at: createdAt + 1,
		tags: [
			['e', note.id],
			['p', note.pubkey]
		],
		content: '👍🏽'
	},
	reactor
);
const metadata = [author, reactor].map((key, index) =>
	finalizeEvent(
		{
			kind: kinds.Metadata,
			created_at: createdAt,
			tags: [],
			content: JSON.stringify({
				name: index === 0 ? 'Sample author' : 'Sample reactor',
				about,
				picture
			})
		},
		key
	)
);

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

test('native emoji dialogs support reactions and preview without a target', async ({
	page,
	context
}, testInfo) => {
	const sent: Event[] = [];
	await context.route('https://**/*', (route) =>
		route.request().url() === picture
			? route.fulfill({
					path: resolve('tests/screenshots/fixtures/avatar.svg'),
					contentType: 'image/svg+xml'
				})
			: route.abort()
	);
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await context.routeWebSocket(e2eRelayUrl, (socket) => {
		socket.onMessage((message) => {
			const parsed = JSON.parse(message.toString()) as
				['REQ', string, ...Filter[]] | ['EVENT', Event] | ['CLOSE', string];
			if (parsed[0] === 'REQ') {
				const [, id, ...filters] = parsed;
				for (const event of [note, reaction, ...metadata]) {
					if (matchFilters(filters, event)) {
						socket.send(JSON.stringify(['EVENT', id, event]));
					}
				}
				socket.send(JSON.stringify(['EOSE', id]));
			} else if (parsed[0] === 'EVENT') {
				sent.push(parsed[1]);
				socket.send(JSON.stringify(['OK', parsed[1].id, true, '']));
			}
		});
	});
	await page.addInitScript(
		(login) => localStorage.setItem('nostter:login', login),
		nip19.nsecEncode(author)
	);
	await page.clock.setFixedTime(new Date('2025-01-01T00:10:00Z'));
	await page.goto(`/${nip19.noteEncode(note.id)}`);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await expectSigningSession(page);

	for (const [event, emoji, name] of [
		[note, '👨‍👩‍👧‍👦', 'note'],
		[reaction, '👍🏽', 'notification']
	] as const) {
		if (event === reaction) {
			await page.locator('nav a[href="/notifications"]:visible').click();
			await expectSigningSession(page);
		}
		const article =
			event === note
				? page.locator('.focused-post article.timeline-item').first()
				: page.getByRole('article').filter({ hasText: 'Sample reactor' }).first();
		const paragraph = article.locator('p.content').first();
		await expect(paragraph).toHaveText(event.content);
		if (event === note) {
			await expect(paragraph.getByRole('button', { name: '👍🏽', exact: true })).toBeVisible();
			await expectImageReady(article.locator('img').first());
		}
		if (event === reaction) {
			const originalPost = page
				.getByRole('article')
				.filter({ hasText: note.content })
				.first();
			await expect(originalPost).toBeVisible();
			await expectImageReady(originalPost.locator('img').first());
			await expect(page).toHaveURL('/notifications');
		}
		await paragraph.getByRole('button', { name: emoji, exact: true }).click();
		const dialog = page.getByRole('dialog', {
			name: event === note ? 'Emoji' : 'Reactions',
			exact: true
		});
		await expect(dialog.locator('.reaction-native')).toHaveText(emoji);
		await expect(dialog.locator('.reaction-people')).toHaveCount(0);
		await expect(dialog.locator('.activity-users')).toHaveCount(0);
		const send = dialog.getByRole('button', { name: `Send ${emoji}`, exact: true });
		await expect(send).toBeVisible();

		const screen = testInfo.project.name.slice('screenshots-'.length);
		await page.mouse.move(0, 0);
		await page.screenshot({
			path: resolve(
				testInfo.project.outputDir,
				'ui-screenshots',
				'thread',
				`native-emoji-${name}.${screen}.png`
			),
			animations: 'disabled'
		});
		await send.click();
		await expect(dialog).toBeHidden();
		await expect
			.poll(() =>
				sent.find((entry) => entry.kind === kinds.Reaction && entry.content === emoji)
			)
			.toMatchObject({
				tags: expect.arrayContaining([
					expect.arrayContaining(['e', note.id]),
					['p', note.pubkey]
				])
			});
		expect(
			sent
				.find((entry) => entry.kind === kinds.Reaction && entry.content === emoji)
				?.tags.some(([name]) => name === 'emoji')
		).toBe(false);
	}

	await page.goto(`/${nip19.npubEncode(note.pubkey)}`);
	await expectSigningSession(page);
	await expect(page.getByRole('heading', { level: 2, name: 'Sample author' })).toBeVisible();
	const biography = page.locator('.about p.content');
	await expect(biography).toHaveText(about);
	await biography.getByRole('button', { name: '🌱', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Emoji', exact: true });
	await expect(dialog.locator('.reaction-native')).toHaveText('🌱');
	await expect(dialog.getByRole('button', { name: 'Send 🌱', exact: true })).toHaveCount(0);
	await expect(dialog.locator('.reaction-people')).toHaveCount(0);
	await expectImageReady(page.locator('main .picture img').first());
	const screen = testInfo.project.name.slice('screenshots-'.length);
	await page.mouse.move(0, 0);
	await page.screenshot({
		path: resolve(
			testInfo.project.outputDir,
			'ui-screenshots',
			'profile',
			`native-emoji-about.${screen}.png`
		),
		animations: 'disabled'
	});
	await dialog.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(dialog).toBeHidden();
});
