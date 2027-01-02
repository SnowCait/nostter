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
import { expectRobohashReady } from './image-ready';
import { expectSigningSession } from '../login-helpers';

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

test('selects notification recipients without changing the reply or quote references', async ({
	page,
	context
}, testInfo) => {
	const login = nip19.nsecEncode(new Uint8Array(32).fill(61));
	const alice = new Uint8Array(32).fill(62);
	const bob = new Uint8Array(32).fill(63);
	const carol = new Uint8Array(32).fill(64);
	const yuki = new Uint8Array(32).fill(65);
	const created_at = 1735689600;
	const metadata = [
		[alice, 'Alice'],
		[bob, 'Bob'],
		[carol, 'Carol'],
		[yuki, 'Yuki']
	].map(([key, name]) =>
		finalizeEvent(
			{
				kind: kinds.Metadata,
				created_at,
				tags: [],
				content: JSON.stringify({ name })
			},
			key as Uint8Array
		)
	);
	const reply = finalizeEvent(
		{
			kind: kinds.ShortTextNote,
			created_at,
			tags: [['p', getPublicKey(bob)]],
			content: 'A post to reply to.'
		},
		alice
	);
	const quote = finalizeEvent(
		{
			kind: kinds.ShortTextNote,
			created_at,
			tags: [],
			content: 'Another post to quote.'
		},
		carol
	);
	const published: Event[] = [];
	const known = [...metadata, reply, quote];
	let quoteRequests = 0;
	await context.route('https://**/*', (route) => route.abort());
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await context.routeWebSocket(e2eRelayUrl, (socket) => {
		socket.onMessage((message) => {
			const [type, value, ...filters] = JSON.parse(message.toString());
			if (type === 'REQ') {
				const requestedQuote = (filters as Filter[]).some(({ ids }) =>
					ids?.includes(quote.id)
				);
				if (requestedQuote) {
					quoteRequests++;
				}
				for (const event of known.filter(
					(event) =>
						(event.id !== quote.id || requestedQuote) &&
						matchFilters(filters as Filter[], event)
				)) {
					socket.send(JSON.stringify(['EVENT', value, event]));
				}
				socket.send(JSON.stringify(['EOSE', value]));
			} else if (type === 'EVENT') {
				published.push(value);
				socket.send(JSON.stringify(['OK', value.id, true, '']));
			}
		});
	});
	await page.addInitScript((login) => localStorage.setItem('nostter:login', login), login);
	await page.clock.setFixedTime(new Date((created_at + 600) * 1000));
	await page.goto(`/${nip19.noteEncode(reply.id)}`);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await expectSigningSession(page);
	await page.locator('.focused-post').getByRole('button', { name: 'Reply', exact: true }).click();
	const composer = page.locator('.note-composer');
	const content = `Hi nostr:${nip19.npubEncode(getPublicKey(yuki))} nostr:${nip19.noteEncode(quote.id)}`;
	await composer.locator('textarea').fill(content);
	const recipients = composer.getByRole('button', { name: /Notification recipients/ });
	await expect(recipients).toContainText('3 / 4');
	await expect(composer.locator('.preview').getByText('Carol', { exact: true })).toBeVisible();
	await expect(composer.locator('.preview').getByText('Yuki', { exact: true })).toBeVisible();
	const screen = testInfo.project.name.slice('screenshots-'.length);
	const capture = async (state: string) => {
		await recipients.scrollIntoViewIfNeeded();
		await composer.locator('textarea').evaluate((element) => {
			element.scrollTop = 0;
		});
		for (const canvas of await composer.locator('canvas:visible').all()) {
			// Off-screen previews can intentionally defer avatar drawing.
			if (
				await canvas.evaluate((element) => {
					const { top, bottom } = element.getBoundingClientRect();
					return top >= 0 && bottom <= innerHeight;
				})
			) {
				await expectRobohashReady(canvas);
			}
		}
		await page.mouse.move(0, 0);
		await page.screenshot({
			path: resolve(
				testInfo.project.outputDir,
				'ui-screenshots',
				'post',
				`notification-recipients-${state}.${screen}.light.png`
			),
			animations: 'disabled'
		});
	};
	await capture('collapsed');
	await recipients.click();
	const aliceBox = composer.getByRole('checkbox', { name: 'Alice', exact: true });
	const bobBox = composer.getByRole('checkbox', { name: 'Bob', exact: true });
	const carolBox = composer.getByRole('checkbox', { name: 'Carol', exact: true });
	await expect(aliceBox).toBeChecked();
	await expect(aliceBox).toBeDisabled();
	await expect(bobBox).toBeChecked();
	await expect(carolBox).not.toBeChecked();
	await capture('expanded');
	await bobBox.uncheck();
	await carolBox.check();
	await composer.locator('textarea').fill(content + '!');
	await expect(bobBox).not.toBeChecked();
	await expect(carolBox).toBeChecked();
	expect(quoteRequests).toBe(1);
	await composer.getByRole('button', { name: 'Post', exact: true }).click();
	await expect.poll(() => published.some((event) => event.content === content + '!')).toBe(true);
	const posted = published.find((event) => event.content === content + '!')!;
	expect(
		posted.tags
			.filter(([name]) => name === 'p')
			.map(([, pubkey]) => pubkey)
			.sort()
	).toEqual([getPublicKey(alice), getPublicKey(yuki), getPublicKey(carol)].sort());
	expect(posted.tags).toContainEqual([
		'e',
		reply.id,
		expect.any(String),
		'root',
		getPublicKey(alice)
	]);
	expect(posted.tags.find(([name]) => name === 'q')?.slice(0, 2)).toEqual(['q', quote.id]);
});
