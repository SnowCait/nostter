import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
	finalizeEvent,
	generateSecretKey,
	kinds,
	matchFilters,
	nip19,
	verifyEvent,
	type Event,
	type Filter
} from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

const pollRelayUrl = 'wss://poll-relay.example/';
const responseRelayUrl = 'wss://poll-response.example/';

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
			tags: [
				['r', pollRelayUrl],
				['r', responseRelayUrl]
			]
		},
		secretKey
	);
	await context.route('https://**/*', (route) => route.abort());
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	for (const relay of [e2eRelayUrl, pollRelayUrl, responseRelayUrl]) {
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
					const ok = relay !== responseRelayUrl && accept(value);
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
	const postedAt = new Date('2026-12-31T00:00:37Z');
	await page.clock.setFixedTime(postedAt);
	await composer.getByRole('button', { name: 'Post', exact: true }).click();
	await expect(composer.getByRole('alert')).toContainText('The poll was published');
	const poll = events.find((event) => event.kind === kinds.Poll)!;
	const quote = events.find((event) => event.kind === kinds.ShortTextNote)!;
	expect(poll.kind).toBe(kinds.Poll);
	expect(poll.content).toBe('Do you like polls?');
	expect(verifyEvent(poll)).toBe(true);
	expect(poll.tags).toEqual(
		expect.arrayContaining([
			['option', '1', 'Yes'],
			['option', '2', 'No'],
			['option', '3', 'Undecided'],
			['polltype', 'multiplechoice'],
			['endsAt', String(new Date('2026-12-31T02:30:00Z').getTime() / 1000)]
		])
	);
	const relayTags = poll.tags
		.filter(([name]) => name === 'relay')
		.map(([, relay]) => new URL(relay).href);
	expect(relayTags).toHaveLength(2);
	expect(relayTags).toEqual(expect.arrayContaining([pollRelayUrl, responseRelayUrl]));
	expect(quote.kind).toBe(kinds.ShortTextNote);
	expect(verifyEvent(quote)).toBe(true);
	expect(nip19.decode(quote.content.replace(/^nostr:/, ''))).toMatchObject({
		type: 'nevent',
		data: {
			id: poll.id,
			kind: kinds.Poll,
			author: poll.pubkey,
			relays: [pollRelayUrl, responseRelayUrl]
		}
	});
	const quoteTag = quote.tags.find(([name]) => name === 'q');
	expect(quoteTag).toEqual(['q', poll.id, expect.any(String), poll.pubkey]);
	expect(new URL(quoteTag![2]).href).toBe(pollRelayUrl);
	rejectQuote = false;
	await composer.getByRole('button', { name: 'Post', exact: true }).click();
	await expect(page).toHaveURL('/home');
	await expect
		.poll(() =>
			events.filter((event) => event.kind === kinds.ShortTextNote).map(({ id }) => id)
		)
		.toEqual([quote.id, quote.id, quote.id, quote.id]);
	expect(events.filter((event) => event.kind === kinds.Poll).map(({ id }) => id)).toEqual([
		poll.id,
		poll.id
	]);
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

for (const failure of ['poll', 'quote'] as const) {
	test(`can return to editing after the ${failure} publication fails`, async ({
		page,
		context
	}) => {
		const events: Event[] = [];
		const failedKind = failure === 'poll' ? kinds.Poll : kinds.ShortTextNote;
		const composer = await openComposer(
			page,
			context,
			true,
			events,
			(event) => event.kind !== failedKind
		);
		await composer.getByRole('button', { name: 'Post', exact: true }).click();
		const message =
			failure === 'poll' ? 'Could not confirm publication' : 'The poll was published';
		await expect(composer.getByRole('alert')).toContainText(message);
		const question = composer.getByPlaceholder('Poll question');
		await expect(question).not.toBeEditable();
		await expect(composer.getByLabel('Option 1', { exact: true })).toBeDisabled();

		if (failure === 'poll') {
			const poll = events.find((event) => event.kind === kinds.Poll)!;
			await composer.getByRole('button', { name: 'Post', exact: true }).click();
			await expect(composer.getByRole('alert')).toContainText(message);
			expect(events.filter((event) => event.kind === kinds.Poll).map(({ id }) => id)).toEqual(
				[poll.id, poll.id, poll.id, poll.id]
			);
			expect(events.some((event) => event.kind === kinds.ShortTextNote)).toBe(false);
		}

		const confirmation = page.waitForEvent('dialog');
		const editing = composer.getByRole('button', { name: 'Return to editing' }).click();
		const dialog = await confirmation;
		expect(dialog.message()).toContain(
			failure === 'poll' ? 'may already be published' : 'has been published'
		);
		expect(dialog.message()).toContain('will not be deleted');
		await dialog.accept();
		await editing;
		await expect(question).toBeEditable();
		await expect(question).toHaveValue('Do you like polls?');
		await composer.getByLabel('Option 1', { exact: true }).fill('Maybe');
		await expect(composer.getByRole('alert')).toHaveCount(0);
	});
}

test('keeps poll creation disabled in reply and quote composers', async ({ page, context }) => {
	const login = nip19.nsecEncode(generateSecretKey());
	const note = finalizeEvent(
		{
			kind: kinds.ShortTextNote,
			content: 'A post to reply to or quote.',
			created_at: Math.floor(Date.now() / 1000),
			tags: []
		},
		generateSecretKey()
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
				if (matchFilters(filters, note)) {
					socket.send(JSON.stringify(['EVENT', id, note]));
				}
				socket.send(JSON.stringify(['EOSE', id]));
			}
		});
	});
	await page.addInitScript((login) => localStorage.setItem('nostter:login', login), login);
	await page.goto(`/${nip19.noteEncode(note.id)}`);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	const post = page.locator('.focused-post');
	const composer = page.locator('.note-composer');
	await post.getByRole('button', { name: 'Reply', exact: true }).click();
	await expect(composer.getByRole('button', { name: 'Create poll', exact: true })).toBeDisabled();
	await page.getByRole('button', { name: 'Close (Esc)' }).click();
	await post.getByRole('button', { name: 'Repost / Quote', exact: true }).click();
	await page.getByRole('menuitem', { name: 'Quote', exact: true }).click();
	await expect(composer.getByRole('button', { name: 'Create poll', exact: true })).toBeDisabled();
});
