import { expect, test } from '@playwright/test';
import { generateSecretKey, kinds, nip19, verifyEvent, type Event } from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

test('creates a poll and publishes a kind 1 quote, retrying only the quote after rejection', async ({
	page,
	context
}) => {
	const login = nip19.nsecEncode(generateSecretKey());
	const events: Event[] = [];
	let rejectQuote = true;
	await context.route('https://**/*', (route) => route.abort());
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await context.routeWebSocket(e2eRelayUrl, (socket) => {
		socket.onMessage((message) => {
			const [type, value] = JSON.parse(message.toString());
			if (type === 'REQ') {
				socket.send(JSON.stringify(['EOSE', value]));
			} else if (type === 'EVENT') {
				events.push(value);
				const ok = value.kind !== kinds.ShortTextNote || !rejectQuote;
				socket.send(
					JSON.stringify(['OK', value.id, ok, ok ? '' : 'blocked: test rejection'])
				);
			}
		});
	});
	await page.addInitScript((login) => localStorage.setItem('nostter:login', login), login);
	await page.goto('/post');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	const composer = page.locator('.note-composer');
	await composer.getByRole('button', { name: 'Options' }).click();
	await composer.getByRole('checkbox', { name: 'Create poll' }).check();
	await composer.getByPlaceholder('Poll question').fill('Do you like polls?');
	await composer.getByLabel('Option 1', { exact: true }).fill('Yes');
	await composer.getByLabel('Option 2', { exact: true }).fill('No');
	await composer.getByRole('button', { name: 'Add option' }).click();
	await composer.getByLabel('Option 3', { exact: true }).fill('Undecided');
	await composer.getByLabel('Poll type').selectOption('multiplechoice');
	const endsAt = '2099-01-01T12:00';
	await composer.getByLabel('End date and time').fill(endsAt);
	await composer.getByLabel('Response relays', { exact: true }).fill('wss://relay.example.org/');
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
			['relay', 'wss://relay.example.org/'],
			[
				'endsAt',
				String(await page.evaluate((value) => new Date(value).getTime() / 1000, endsAt))
			]
		])
	);
	expect(quote.kind).toBe(kinds.ShortTextNote);
	expect(verifyEvent(quote)).toBe(true);
	expect(nip19.decode(quote.content.replace(/^nostr:/, ''))).toMatchObject({
		type: 'nevent',
		data: { id: poll.id, kind: kinds.Poll, author: poll.pubkey }
	});
	const quoteTag = quote.tags.find(([name]) => name === 'q');
	expect(quoteTag).toEqual(['q', poll.id, expect.any(String), poll.pubkey]);
	expect(new URL(quoteTag![2]).href).toBe(e2eRelayUrl);
	rejectQuote = false;
	await composer.getByRole('button', { name: 'Post', exact: true }).click();
	await expect(page).toHaveURL('/home');
	expect(events.filter((event) => event.kind === kinds.Poll)).toHaveLength(1);
	expect(
		events.filter((event) => event.kind === kinds.ShortTextNote).map(({ id }) => id)
	).toEqual([quote.id, quote.id]);
});
