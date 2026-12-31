import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { finalizeEvent, kinds, matchFilters, nip19, type Event, type Filter } from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';
import { expectSigningSession } from '../login-helpers';
import { expectImageReady } from './image-ready';

const createdAt = 1735689600;
const endsAt = createdAt + 1800;
const author = new Uint8Array(32).fill(71);
const viewer = new Uint8Array(32).fill(72);
const picture = 'https://profile-images.example/avatar.svg';
const relays = ['wss://poll-one.example/', 'wss://poll-two.example/'];

const poll = finalizeEvent(
	{
		kind: kinds.Poll,
		created_at: createdAt,
		content: 'What should we have for lunch?',
		tags: [
			['option', '1', 'Pizza'],
			['option', '2', 'Pasta'],
			['option', '3', 'Curry'],
			...relays.map((relay) => ['relay', relay]),
			['polltype', 'multiplechoice'],
			['endsAt', String(endsAt)]
		]
	},
	author
);
const response = (key: number, seconds: number, choices: string[]) =>
	finalizeEvent(
		{
			kind: kinds.PollResponse,
			created_at: createdAt + seconds,
			content: '',
			tags: [['e', poll.id], ...choices.map((id) => ['response', id])]
		},
		new Uint8Array(32).fill(key)
	);
const first = response(73, 10, ['1', '2']);
const latest = response(73, 20, ['1']);
const second = response(74, 30, ['1', '2']);
const metadata = finalizeEvent(
	{
		kind: kinds.Metadata,
		created_at: createdAt,
		content: JSON.stringify({ name: 'Poll author', picture }),
		tags: []
	},
	author
);

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });
test('poll results are fetched only on demand from the designated relays', async ({
	page,
	context
}, testInfo) => {
	const requests: { relay: string; filter: Filter }[] = [];
	const secondRelayEvents = [latest, second, response(75, 1801, ['3'])];
	let delaySecondRelay = true;
	await context.route('https://**/*', (route) =>
		route.request().url() === picture
			? route.fulfill({
					path: resolve('tests/screenshots/fixtures/avatar.svg'),
					contentType: 'image/svg+xml'
				})
			: route.abort()
	);
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	for (const [relay, events] of [
		[e2eRelayUrl, [poll, metadata]],
		[relays[0], [first, latest]],
		[relays[1], secondRelayEvents]
	] as const) {
		await context.routeWebSocket(relay, (socket) => {
			socket.onMessage((message) => {
				const parsed = JSON.parse(message.toString()) as
					['REQ', string, ...Filter[]] | ['EVENT', Event] | ['CLOSE', string];
				if (parsed[0] === 'REQ') {
					const [, id, ...filters] = parsed;
					let isPollResponseRequest = false;
					for (const filter of filters) {
						if (
							filter.kinds?.includes(kinds.PollResponse) &&
							filter['#e']?.includes(poll.id)
						) {
							requests.push({ relay, filter });
							isPollResponseRequest = true;
						}
					}
					if (relay === relays[1] && isPollResponseRequest && delaySecondRelay) {
						return;
					}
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
	}

	await page.addInitScript(
		(login) => localStorage.setItem('nostter:login', login),
		nip19.nsecEncode(viewer)
	);
	await page.clock.setFixedTime(new Date((createdAt + 600) * 1000));
	await page.goto(`/${nip19.noteEncode(poll.id)}`);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await expectSigningSession(page);
	const article = page.locator('.focused-post article.timeline-item');
	await expect(article.getByText(poll.content, { exact: true })).toBeVisible();
	await expect(article.getByText('until 1/1/2025, 12:30 AM', { exact: true })).toBeVisible();
	await expectImageReady(article.locator('img').first());
	const view = article.getByRole('button', { name: 'View result', exact: true });
	await expect(view).toBeVisible();
	await expect(article.locator('.vote-count')).toHaveCount(0);
	expect(requests).toEqual([]);

	await view.click();
	await expect(article.locator('.vote-count')).toHaveText(['1 vote', '0 votes', '0 votes']);
	const loading = article.getByRole('status', { name: 'Loading results…' });
	await expect(loading).toBeVisible();
	await expect.poll(() => requests.length).toBe(2);

	const screen = testInfo.project.name.slice('screenshots-'.length);
	await page.mouse.move(0, 0);
	await page.screenshot({
		path: resolve(
			testInfo.project.outputDir,
			'ui-screenshots',
			'thread',
			`poll-results-loading.${screen}.png`
		),
		animations: 'disabled'
	});

	// Closing before EOSE must not cache the partial aggregate as complete.
	await article.getByRole('button', { name: 'Hide result', exact: true }).click();
	await expect(article.locator('.vote-count')).toHaveCount(0);
	await expect(loading).toBeHidden();
	delaySecondRelay = false;
	await view.click();
	await expect(article.locator('.vote-count')).toHaveText(['2 votes', '1 vote', '0 votes']);
	await expect(article.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled();
	await expect(loading).toBeHidden();
	expect(requests).toHaveLength(4);
	expect(
		requests
			.slice(0, 2)
			.map(({ relay }) => relay)
			.sort()
	).toEqual([...relays].sort());
	for (const { filter } of requests) {
		expect(filter).toMatchObject({
			kinds: [kinds.PollResponse],
			'#e': [poll.id],
			until: endsAt
		});
	}

	await page.mouse.move(0, 0);
	await page.screenshot({
		path: resolve(
			testInfo.project.outputDir,
			'ui-screenshots',
			'thread',
			`poll-results.${screen}.png`
		),
		animations: 'disabled'
	});
	await article.getByRole('button', { name: 'Hide result', exact: true }).click();
	await expect(article.locator('.vote-count')).toHaveCount(0);
	secondRelayEvents.push(response(76, 40, ['3']));
	await view.click();
	await expect(article.locator('.vote-count')).toHaveText(['2 votes', '1 vote', '0 votes']);
	expect(requests).toHaveLength(4);
	await article.getByRole('button', { name: 'Refresh', exact: true }).click();
	await expect(article.locator('.vote-count')).toHaveText(['2 votes', '1 vote', '1 vote']);
	await expect(article.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled();
	expect(requests).toHaveLength(6);
	await article.getByRole('button', { name: 'Hide result', exact: true }).click();

	const vote = article.getByRole('button', { name: 'Vote', exact: true });
	await article.getByRole('checkbox', { name: 'Pizza', exact: true }).check();
	await expect(vote).toBeEnabled();
	await vote.click();
	await expect(vote).toBeDisabled();
	await view.click();
	await expect(article.locator('.vote-count')).toHaveText(['2 votes', '1 vote', '1 vote']);

	expect(requests).toHaveLength(6);

	await page.clock.setFixedTime(new Date((endsAt + 1) * 1000));
	await page.reload();
	await expectSigningSession(page);
	await article.getByRole('checkbox', { name: 'Pizza', exact: true }).check();
	await expect(vote).toBeDisabled();
	await view.click();
	await expect(article.locator('.vote-count')).toHaveText(['2 votes', '1 vote', '1 vote']);
});
