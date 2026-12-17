import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { finalizeEvent, kinds, matchFilters, nip19, type Filter } from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';

const keys = Array.from({ length: 30 }, (_, index) => new Uint8Array(32).fill(index + 1));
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

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

for (const count of [2, 30]) {
	test(`reactions fit alongside ${count} profiles`, async ({ page, context }, testInfo) => {
		const reactors = keys.slice(0, count);
		const metadata = reactors.map((key, index) =>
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
			{ content: '+', key: keys[0], tags: [] as string[][] },
			{ content: emojiUrl, key: keys[0], tags: [] as string[][] },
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
		await expect(longRow.locator('.count')).toHaveText(String(count));
		await expect(longRow.locator('ul a')).toHaveCount(count);
		await expect(longRow.locator('ul img')).toHaveCount(count);
		for (const image of await longRow.locator('ul img').all()) {
			await expect(image).toBeVisible();
			await expect
				.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
				.toBeGreaterThan(0);
		}
		await expect(rows.filter({ hasText: '👍' }).locator('.count')).toHaveText(String(count));
		await expect(rows.filter({ hasText: '👍' }).locator('.icon')).toHaveText('👍');
		await expect(rows.locator('.heart svg')).toHaveCount(1);
		await expect(rows.filter({ hasText: emojiUrl }).locator('.icon')).toHaveText(emojiUrl);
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
			const profileBoxes = [...profiles.querySelectorAll('img')].map((image) =>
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
					profileBoxes[0].top === profileBoxes[1].top &&
					profileBoxes[0].right <= profileBoxes[1].left,
				profilesWrapped: profileBoxes.some((profile) => profile.top > profileBoxes[0].top),
				profilesVisible: profileBoxes.every(
					(profile) =>
						profile.left >= box.left &&
						profile.right <= box.right &&
						profile.bottom <= box.bottom
				),
				iconVisible: iconBox.width > 0,
				nextBelow: box.bottom <= next.getBoundingClientRect().top,
				pageFits:
					document.documentElement.scrollWidth <= document.documentElement.clientWidth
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
			profilesWrapped: count > 2,
			profilesVisible: true,
			iconVisible: true,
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
				`reactions-${count}.${screen}.png`
			),
			animations: 'disabled',
			fullPage: true
		});
		const normalIcon = rows.filter({ hasText: '👍' }).locator('.icon');
		await expect(normalIcon).toBeVisible();
		expect(await normalIcon.evaluate((icon) => icon.scrollWidth <= icon.clientWidth)).toBe(
			true
		);
		const normalRow = rows.filter({ hasText: '👍' });
		await expect(normalRow.locator('ul img')).toHaveCount(count);
		expect(
			await normalRow.evaluate((row) => {
				const bounds = row.getBoundingClientRect();
				const icons = [...row.querySelectorAll('ul img')].map((image) =>
					image.getBoundingClientRect()
				);
				return (
					icons.every(
						(icon) =>
							icon.width > 0 &&
							icon.right <= bounds.right &&
							icon.bottom <= bounds.bottom
					) && bounds.bottom <= row.nextElementSibling!.getBoundingClientRect().top
				);
			})
		).toBe(true);
		await custom.click();
		await expect(page.locator('.popover').getByAltText('example')).toBeVisible();
	});
}
