import { expect, test } from '@playwright/test';
import { finalizeEvent, generateSecretKey, kinds, nip19, type Filter } from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

test('loads a post available only from its relay hint', async ({ page, context }) => {
	const relayHint = 'wss://relay.example.com/';
	const event = finalizeEvent(
		{
			kind: kinds.ShortTextNote,
			created_at: Math.floor(Date.now() / 1000),
			tags: [],
			content: 'A post available from its relay hint.'
		},
		generateSecretKey()
	);
	let defaultRequests = 0;
	let hintRequests = 0;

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
				if (filters.some((filter) => filter.ids?.includes(event.id))) {
					defaultRequests++;
				}
				socket.send(JSON.stringify(['EOSE', id]));
			}
		});
	});
	await context.routeWebSocket(relayHint, (socket) => {
		socket.onMessage((message) => {
			const [type, id, ...filters] = JSON.parse(message.toString()) as [
				string,
				string,
				...Filter[]
			];
			if (type === 'REQ') {
				if (filters.some((filter) => filter.ids?.includes(event.id))) {
					hintRequests++;
					socket.send(JSON.stringify(['EVENT', id, event]));
				}
				socket.send(JSON.stringify(['EOSE', id]));
			}
		});
	});

	await page.goto(`/${nip19.neventEncode({ id: event.id, relays: [relayHint] })}`);
	await expect(page.getByRole('article').filter({ hasText: event.content })).toBeVisible();
	await expect.poll(() => defaultRequests).toBeGreaterThan(0);
	expect(hintRequests).toBeGreaterThan(0);
});
