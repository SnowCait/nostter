import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { finalizeEvent, kinds, matchFilters, nip19, type Filter } from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';

const keys = [1, 2].map((value) => new Uint8Array(32).fill(value));
const createdAt = 1735689600;
const picture = 'https://profile-images.example/avatar.svg';
const emojiUrl = 'https://profile-images.example/emoji.svg';
const longReaction = '😀'.repeat(200);
const note = finalizeEvent(
	{
		kind: kinds.ShortTextNote,
		created_at: createdAt,
		tags: [],
		content: 'A thread with reactions.'
	},
	keys[0]
);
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
	{ content: longReaction, key: keys[0], tags: [] },
	{ content: longReaction, key: keys[1], tags: [] },
	{ content: '👍', key: keys[0], tags: [] },
	{ content: '+', key: keys[0], tags: [] },
	{ content: ':example:', key: keys[0], tags: [['emoji', 'example', emojiUrl]] }
].map(({ content, key, tags }, index) =>
	finalizeEvent(
		{
			kind: kinds.Reaction,
			created_at: createdAt + index + 1,
			tags: [['e', note.id], ...tags],
			content
		},
		key
	)
);

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

test('long reactions fit alongside counts and profiles', async ({ page, context }, testInfo) => {
	await context.route('https://**/*', (route) => {
		if ([picture, emojiUrl].includes(route.request().url())) {
			return route.fulfill({
				path: resolve('tests/screenshots/fixtures/avatar.svg'),
				contentType: 'image/svg+xml'
			});
		}
		return route.abort();
	});
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await context.routeWebSocket(e2eRelayUrl, (socket) => {
		socket.onMessage((message) => {
			const [type, id, ...filters] = JSON.parse(message.toString()) as [
				string,
				string,
				...Filter[]
			];
			if (type === 'REQ') {
				for (const event of [note, ...metadata, ...reactions]) {
					if (matchFilters(filters, event)) {
						socket.send(JSON.stringify(['EVENT', id, event]));
					}
				}
				socket.send(JSON.stringify(['EOSE', id]));
			}
		});
	});
	await page.goto(`/${nip19.noteEncode(note.id)}`);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	const rows = page.locator('section.reaction');
	const longRow = rows.filter({ hasText: longReaction });
	await expect(longRow.locator('.count')).toHaveText('2');
	await expect(longRow.locator('ul a')).toHaveCount(2);
	await expect(longRow.locator('ul img')).toHaveCount(2);
	for (const image of await longRow.locator('ul img').all()) {
		await expect(image).toBeVisible();
		await expect
			.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
			.toBeGreaterThan(0);
	}
	await expect(rows.filter({ hasText: '👍' }).locator('.count')).toHaveText('1');
	await expect(rows.filter({ hasText: '👍' }).locator('.icon')).toHaveText('👍');
	await expect(rows.locator('.heart svg')).toHaveCount(1);
	const custom = rows.getByRole('button').filter({ has: page.getByAltText('example') });
	await expect(custom).toBeVisible();

	const layout = await longRow.evaluate((row) => {
		const icon = row.querySelector<HTMLElement>('.icon')!;
		const count = row.querySelector<HTMLElement>('.count')!;
		const profiles = row.querySelector<HTMLElement>('ul')!;
		const next = row.nextElementSibling!;
		const box = row.getBoundingClientRect();
		const iconBox = icon.getBoundingClientRect();
		const countBox = count.getBoundingClientRect();
		const profileBox = profiles.getBoundingClientRect();
		const [firstProfile, secondProfile] = [...profiles.querySelectorAll('img')].map((image) =>
			image.getBoundingClientRect()
		);
		const style = getComputedStyle(icon);
		return {
			truncated: icon.scrollWidth > icon.clientWidth,
			whiteSpace: style.whiteSpace,
			overflow: style.overflowX,
			ellipsis: style.textOverflow,
			iconBeforeCount: iconBox.right <= countBox.left,
			countBeforeProfiles: countBox.right <= profileBox.left,
			profilesInsideRow: profileBox.right <= box.right,
			profilesSideBySide:
				firstProfile.top === secondProfile.top && firstProfile.right <= secondProfile.left,
			nextBelow: box.bottom <= next.getBoundingClientRect().top,
			pageFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth
		};
	});
	expect(layout).toEqual({
		truncated: true,
		whiteSpace: 'nowrap',
		overflow: 'hidden',
		ellipsis: 'ellipsis',
		iconBeforeCount: true,
		countBeforeProfiles: true,
		profilesInsideRow: true,
		profilesSideBySide: true,
		nextBelow: true,
		pageFits: true
	});
	await longRow.scrollIntoViewIfNeeded();
	await page.mouse.move(0, 0);
	const screen = testInfo.project.name.slice('screenshots-'.length);
	await page.screenshot({
		path: resolve(
			testInfo.project.outputDir,
			'ui-screenshots',
			'thread',
			`reactions.${screen}.png`
		),
		animations: 'disabled'
	});
	await custom.click();
	await expect(page.locator('.popover').getByAltText('example')).toBeVisible();
});
