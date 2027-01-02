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
import { expectSigningSession } from '../login-helpers';
import { expectImageReady } from './image-ready';

const issuer = new Uint8Array(32).fill(101);
const recipient = new Uint8Array(32).fill(102);
const createdAt = 1735689600;
const picture = 'https://profile-images.example/avatar.svg';
const badgeImage = 'https://profile-images.example/badge.svg';
const title = 'New Year 2027 participation badge';
const description = 'A commemorative badge for everyone who joined the New Year event.';
const definition = finalizeEvent(
	{
		kind: 30009,
		created_at: createdAt,
		content: '',
		tags: [
			['d', 'new-year'],
			['name', title],
			['description', description],
			['image', badgeImage]
		]
	},
	issuer
);
const address = `30009:${definition.pubkey}:new-year`;
const award = finalizeEvent(
	{
		kind: kinds.BadgeAward,
		created_at: createdAt + 1,
		content: '',
		tags: [
			['a', address],
			['p', getPublicKey(recipient)]
		]
	},
	issuer
);

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });
test('badge details share a responsive layout and awards show their acceptance state', async ({
	page,
	context
}, testInfo) => {
	const events: Event[] = [
		definition,
		award,
		...[
			{ key: issuer, name: 'Badge issuer' },
			{ key: recipient, name: 'Badge recipient' }
		].map(({ key, name }) =>
			finalizeEvent(
				{
					kind: kinds.Metadata,
					created_at: createdAt,
					content: JSON.stringify({ name, picture }),
					tags: []
				},
				key
			)
		)
	];
	const sent: Event[] = [];
	await context.route('https://**/*', (route) => {
		switch (route.request().url()) {
			case picture:
				return route.fulfill({
					path: resolve('tests/screenshots/fixtures/avatar.svg'),
					contentType: 'image/svg+xml'
				});
			case badgeImage:
				return route.fulfill({
					path: resolve('tests/screenshots/fixtures/badge.svg'),
					contentType: 'image/svg+xml'
				});
			default:
				return route.abort();
		}
	});
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await context.routeWebSocket(e2eRelayUrl, (socket) => {
		socket.onMessage((message) => {
			const parsed = JSON.parse(message.toString()) as
				['REQ', string, ...Filter[]] | ['EVENT', Event] | ['CLOSE', string];
			if (parsed[0] === 'REQ') {
				const [, id, ...filters] = parsed;
				for (const event of events) {
					if (matchFilters(filters, event)) {
						socket.send(JSON.stringify(['EVENT', id, event]));
					}
				}
				socket.send(JSON.stringify(['EOSE', id]));
			} else if (parsed[0] === 'EVENT') {
				sent.push(parsed[1]);
				events.push(parsed[1]);
				socket.send(JSON.stringify(['OK', parsed[1].id, true, '']));
			}
		});
	});
	await page.addInitScript(
		(login) => localStorage.setItem('nostter:login', login),
		nip19.nsecEncode(recipient)
	);
	await page.clock.setFixedTime(new Date((createdAt + 600) * 1000));

	const screenshot = async (name: string) => {
		const screen = testInfo.project.name.slice('screenshots-'.length);
		await page.mouse.move(0, 0);
		await page.screenshot({
			path: resolve(
				testInfo.project.outputDir,
				'ui-screenshots',
				'badges',
				`${name}.${screen}.png`
			),
			animations: 'disabled'
		});
	};

	await page.goto(`/${nip19.noteEncode(definition.id)}`);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await expectSigningSession(page);
	const details = page.locator('.focused-post article.timeline-item');
	await expect(details.getByRole('heading', { name: title })).toBeVisible();
	await expect(details.getByText(description, { exact: true })).toBeVisible();
	await expectImageReady(details.locator('img'), 200);
	await expect(details.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0);
	await screenshot('definition');

	await page.locator('nav a[href="/notifications"]:visible').click();
	await expectSigningSession(page);
	const notification = page.locator('article.timeline-item:visible').filter({ hasText: title });
	await expect(notification.getByText('Badge issuer', { exact: true })).toBeVisible();
	await expectImageReady(notification.locator(`img[src="${picture}"]`));
	await expectImageReady(notification.locator(`img[src="${badgeImage}"]`), 200);
	const accept = notification.getByRole('button', { name: 'Accept', exact: true });
	await expect(accept).toBeEnabled();
	await screenshot('award-pending');

	await accept.click();
	await expect(notification.getByText('Accepted', { exact: true })).toBeVisible();
	await expect(accept).toHaveCount(0);
	await expect(notification.getByRole('button', { name: 'Accepted', exact: true })).toHaveCount(
		0
	);
	await expect
		.poll(() => sent.find((event) => event.kind === 10008))
		.toMatchObject({
			tags: expect.arrayContaining([
				expect.arrayContaining(['a', address]),
				expect.arrayContaining(['e', award.id])
			])
		});
	await screenshot('award-accepted');
});
