import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import {
	finalizeEvent,
	generateSecretKey,
	getPublicKey,
	kinds,
	matchFilters,
	nip19,
	Relay,
	type Event,
	type Filter
} from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';
import { expectSigningSession } from '../login-helpers';
import { expectImageReady } from './image-ready';

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

test('home suggests finding people when the signing account has no follows', async ({
	page,
	context
}, testInfo) => {
	const key = new Uint8Array(32).fill(testInfo.project.name === 'screenshots-desktop' ? 51 : 52);
	const pubkey = getPublicKey(key);
	const createdAt = 1735775998;
	const relay = await Relay.connect(e2eRelayUrl);
	try {
		await relay.publish(
			finalizeEvent(
				{
					kind: kinds.Metadata,
					created_at: createdAt,
					tags: [],
					content: JSON.stringify({
						name: 'home-user',
						display_name: 'Home User',
						picture: 'https://profile-images.example/avatar.svg'
					})
				},
				key
			)
		);
		const publishContacts = (followees: string[], created_at: number) =>
			relay.publish(
				finalizeEvent(
					{
						kind: kinds.Contacts,
						created_at,
						tags: followees.map((followee) => ['p', followee]),
						content: ''
					},
					key
				)
			);

		await publishContacts([], createdAt);
		await context.route('https://**/*', (route) => {
			if (route.request().url() === 'https://profile-images.example/avatar.svg') {
				return route.fulfill({
					path: resolve('tests/screenshots/fixtures/avatar.svg'),
					contentType: 'image/svg+xml'
				});
			}
			return route.abort();
		});
		await context.routeWebSocket('wss://**', (socket) => socket.close());
		await page.addInitScript((login) => {
			localStorage.setItem('nostter:login', login);
		}, nip19.nsecEncode(key));
		await page.goto('/public');
		await page.getByRole('button', { name: 'OK', exact: true }).click();
		await page.clock.setFixedTime(new Date('2025-01-02T00:00:00Z'));
		await page.goto('/home');
		await expectSigningSession(page);

		const guide = page.getByRole('region', { name: 'Find people to follow' });
		const publicTimeline = guide.getByRole('link', { name: 'View the public timeline' });
		await expect(guide).toBeVisible();
		await expect(publicTimeline).toHaveAttribute('href', '/public');
		await expect(page).toHaveURL('/home');
		await publishContacts([pubkey], createdAt + 1);
		await expect(guide).toHaveCount(0);
		await publishContacts([], createdAt + 2);
		await expect(guide).toBeVisible();

		const content = 'A post from my own account.';
		const postTime = createdAt + 2;
		await relay.publish(
			finalizeEvent(
				{
					kind: kinds.ShortTextNote,
					created_at: postTime,
					tags: [],
					content
				},
				key
			)
		);
		const post = page.getByRole('article').filter({ hasText: content });
		await expect(post).toBeInViewport();
		await expect(post.getByText('Home User', { exact: true }).first()).toBeVisible();
		await expectImageReady(post.locator('img').first(), 192);
		await expect(guide).toBeVisible();
		await page.clock.setFixedTime(new Date((postTime + 60) * 1000));
		await page.mouse.move(0, 0);

		const screen = testInfo.project.name.slice('screenshots-'.length);
		for (const colorScheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme });
			if (colorScheme === 'dark') {
				await expect(page.locator('html')).toHaveClass('dark');
			}
			await page.screenshot({
				path: resolve(
					testInfo.project.outputDir,
					'ui-screenshots',
					'home',
					`follow-discovery.${screen}.${colorScheme}.png`
				),
				animations: 'disabled',
				fullPage: false
			});
		}

		await publishContacts([getPublicKey(generateSecretKey())], createdAt + 3);
		await expect(guide).toHaveCount(0);
		await publishContacts([], createdAt + 4);
		await publicTimeline.click();
		await expect(page).toHaveURL('/public');
	} finally {
		relay.close();
	}
});

test('home reaction filters migrate and toggle independently by sender', async ({
	page,
	context
}, testInfo) => {
	const viewer = new Uint8Array(32).fill(61);
	const other = new Uint8Array(32).fill(62);
	const viewerPubkey = getPublicKey(viewer);
	const otherPubkey = getPublicKey(other);
	const createdAt = 1735775900;
	const picture = 'https://profile-images.example/avatar.svg';
	const make = (
		key: Uint8Array,
		kind: number,
		content: string,
		tags: string[][],
		seconds: number
	) => finalizeEvent({ kind, content, tags, created_at: createdAt + seconds }, key);
	const note = make(viewer, kinds.ShortTextNote, 'A home timeline note.', [], 1);
	const otherNote = make(other, kinds.ShortTextNote, 'Another note.', [], 2);
	const ownReaction = make(
		viewer,
		kinds.Reaction,
		'👍',
		[
			['e', otherNote.id],
			['p', otherPubkey]
		],
		3
	);
	const otherReaction = make(
		other,
		kinds.Reaction,
		'❤️',
		[
			['e', note.id],
			['p', viewerPubkey]
		],
		4
	);
	const events = [
		make(viewer, kinds.Metadata, JSON.stringify({ name: 'Viewer', picture }), [], 0),
		make(other, kinds.Metadata, JSON.stringify({ name: 'Other user', picture }), [], 0),
		make(viewer, kinds.Contacts, '', [['p', otherPubkey]], 0),
		note,
		otherNote,
		ownReaction,
		otherReaction
	];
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
				for (const event of events) {
					if (matchFilters(filters, event)) {
						socket.send(JSON.stringify(['EVENT', id, event]));
					}
				}
				socket.send(JSON.stringify(['EOSE', id]));
			} else if (parsed[0] === 'EVENT') {
				socket.send(JSON.stringify(['OK', parsed[1].id, true, '']));
			}
		});
	});

	await page.addInitScript((login) => {
		localStorage.setItem('nostter:login', login);
		const key = 'nostter:preference:timeline-filter:home';
		if (localStorage.getItem(key) === null) {
			localStorage.setItem(key, JSON.stringify({ excludeCategories: ['reactions'] }));
		}
	}, nip19.nsecEncode(viewer));
	await page.goto('/public');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await page.clock.setFixedTime(new Date((createdAt + 100) * 1000));
	await page.goto('/home');
	await expectSigningSession(page);
	await expect(page.getByText(note.content, { exact: true }).first()).toBeVisible();

	const ownItem = page.locator(`[id="${ownReaction.id}"]`);
	const otherItem = page.locator(`[id="${otherReaction.id}"]`);
	const open = page.getByRole('button', { name: 'Filter', exact: true });
	const own = page.getByRole('checkbox', { name: 'Reactions sent by me' });
	const others = page.getByRole('checkbox', { name: 'Reactions sent by others' });
	await open.click();
	await expect(own).not.toBeChecked();
	await expect(others).not.toBeChecked();
	await expect(ownItem).toHaveCount(0);
	await expect(otherItem).toHaveCount(0);

	await own.check();
	await expect(ownItem).toBeVisible();
	await expect(otherItem).toHaveCount(0);
	await others.check();
	await expect(otherItem).toBeVisible();
	await own.uncheck();
	await expect(ownItem).toHaveCount(0);
	await expect(otherItem).toBeVisible();

	await page.reload();
	await expectSigningSession(page);
	await expect(otherItem).toBeVisible();
	await expect(ownItem).toHaveCount(0);
	await open.click();
	await expect(own).not.toBeChecked();
	await expect(others).toBeChecked();
	await own.check();
	await expect(ownItem).toBeVisible();
	await expect(otherItem).toBeVisible();
	await expect(ownItem.getByText(otherNote.content, { exact: true }).first()).toBeVisible();
	await expect(otherItem.getByText(note.content, { exact: true }).first()).toBeVisible();
	await expectImageReady(ownItem.locator('img').first(), 192);
	await expectImageReady(otherItem.locator('img').first(), 192);
	const screen = testInfo.project.name.slice('screenshots-'.length);
	await page.mouse.move(0, 0);
	await page.screenshot({
		path: resolve(
			testInfo.project.outputDir,
			'ui-screenshots',
			'home',
			`reaction-filter.${screen}.png`
		),
		animations: 'disabled'
	});
});
