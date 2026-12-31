import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
	finalizeEvent,
	generateSecretKey,
	kinds,
	nip19,
	verifyEvent,
	type Event
} from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

const pollRelayUrl = 'wss://poll-relay.example/';

async function openComposer(
	page: Page,
	context: BrowserContext,
	publicRelay: boolean,
	events: Event[],
	accept: (event: Event) => boolean
) {
	const secretKey = generateSecretKey();
	const login = nip19.nsecEncode(secretKey);
	const relayList = finalizeEvent(
		{
			kind: kinds.RelayList,
			content: '',
			created_at: Math.floor(Date.now() / 1000),
			tags: [['r', pollRelayUrl]]
		},
		secretKey
	);
	await context.route('https://**/*', (route) => route.abort());
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	for (const relay of [e2eRelayUrl, pollRelayUrl]) {
		await context.routeWebSocket(relay, (socket) => {
			socket.onMessage((message) => {
				const [type, value, ...filters] = JSON.parse(message.toString());
				if (type === 'REQ') {
					if (
						publicRelay &&
						filters.some(
							(filter: { kinds?: number[]; authors?: string[] }) =>
								filter.kinds?.includes(kinds.RelayList) &&
								filter.authors?.includes(relayList.pubkey)
						)
					) {
						socket.send(JSON.stringify(['EVENT', value, relayList]));
					}
					socket.send(JSON.stringify(['EOSE', value]));
				} else if (type === 'EVENT') {
					events.push(value);
					const ok = accept(value);
					socket.send(
						JSON.stringify(['OK', value.id, ok, ok ? '' : 'blocked: test rejection'])
					);
				}
			});
		});
	}
	await page.addInitScript((login) => localStorage.setItem('nostter:login', login), login);
	await page.goto('/post');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	const composer = page.locator('.note-composer');
	await composer.getByRole('button', { name: 'Create poll', exact: true }).click();
	await composer.getByPlaceholder('Poll question').fill('Do you like polls?');
	await composer.getByLabel('Option 1', { exact: true }).fill('Yes');
	await composer.getByLabel('Option 2', { exact: true }).fill('No');
	return composer;
}

test('creates a poll and publishes a kind 1 quote, retrying only the quote after rejection', async ({
	page,
	context
}) => {
	const events: Event[] = [];
	let rejectQuote = true;
	const composer = await openComposer(
		page,
		context,
		true,
		events,
		(event) => event.kind !== kinds.ShortTextNote || !rejectQuote
	);
	await expect(composer.getByLabel('Days', { exact: true })).toHaveValue('1');
	await composer.getByRole('button', { name: 'Remove poll', exact: true }).click();
	await expect(composer.getByPlaceholder('Poll question')).toBeHidden();
	await composer.getByRole('button', { name: 'Create poll', exact: true }).click();
	await composer.getByLabel('Option 1', { exact: true }).fill('Yes');
	await composer.getByLabel('Option 2', { exact: true }).fill('No');
	await composer.getByRole('button', { name: 'Add option' }).click();
	await composer.getByLabel('Option 3', { exact: true }).fill('Undecided');
	await composer.getByRole('button', { name: 'Remove option 3' }).click();
	await expect(composer.getByLabel('Option 3', { exact: true })).toBeHidden();
	await composer.getByRole('button', { name: 'Add option' }).click();
	await composer.getByLabel('Option 3', { exact: true }).fill('Undecided');
	const allowMultiple = composer.getByRole('checkbox', { name: 'Allow multiple answers' });
	await expect(allowMultiple).not.toBeChecked();
	await allowMultiple.check();
	await composer.getByLabel('Days', { exact: true }).fill('0');
	await composer.getByLabel('Hours', { exact: true }).fill('2');
	await composer.getByLabel('Minutes', { exact: true }).fill('30');
	const postedAt = new Date('2026-12-31T00:00:00Z');
	await page.clock.setFixedTime(postedAt);
	await composer.getByRole('button', { name: 'Post', exact: true }).click();
	await expect(composer.getByRole('alert')).toContainText('The poll was published');
	const [poll, quote] = events.filter(
		(event) => event.kind === kinds.Poll || event.kind === kinds.ShortTextNote
	);
	expect(poll.kind).toBe(kinds.Poll);
	expect(poll.content).toBe('Do you like polls?');
	expect(verifyEvent(poll)).toBe(true);
	expect(poll.tags).toEqual(
		expect.arrayContaining([
			['option', '1', 'Yes'],
			['option', '2', 'No'],
			['option', '3', 'Undecided'],
			['polltype', 'multiplechoice'],
			['endsAt', String(postedAt.getTime() / 1000 + 9000)]
		])
	);
	const relayTag = poll.tags.find(([name]) => name === 'relay');
	expect(relayTag).toEqual(['relay', expect.any(String)]);
	expect(new URL(relayTag![1]).href).toBe(pollRelayUrl);
	expect(quote.kind).toBe(kinds.ShortTextNote);
	expect(verifyEvent(quote)).toBe(true);
	expect(nip19.decode(quote.content.replace(/^nostr:/, ''))).toMatchObject({
		type: 'nevent',
		data: { id: poll.id, kind: kinds.Poll, author: poll.pubkey }
	});
	const quoteTag = quote.tags.find(([name]) => name === 'q');
	expect(quoteTag).toEqual(['q', poll.id, expect.any(String), poll.pubkey]);
	expect(new URL(quoteTag![2]).href).toBe(pollRelayUrl);
	rejectQuote = false;
	await composer.getByRole('button', { name: 'Post', exact: true }).click();
	await expect(page).toHaveURL('/home');
	expect(events.filter((event) => event.kind === kinds.Poll)).toHaveLength(1);
	expect(
		events.filter((event) => event.kind === kinds.ShortTextNote).map(({ id }) => id)
	).toEqual([quote.id, quote.id]);
});

test('does not publish a poll when no suitable response relay is available', async ({
	page,
	context
}) => {
	const events: Event[] = [];
	const composer = await openComposer(page, context, false, events, () => true);
	await composer.getByRole('button', { name: 'Post', exact: true }).click();
	await expect(composer.getByRole('alert')).toContainText('No suitable public write relay');
	expect(events.some((event) => event.kind === kinds.Poll)).toBe(false);
});
