import { expect, test, type WebSocketRoute } from '@playwright/test';
import {
	finalizeEvent,
	generateSecretKey,
	getPublicKey,
	kinds,
	nip19,
	type Filter
} from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

for (const mode of ['past', 'realtime'] as const) {
	test(`opens a ${mode} search result when the post cannot be fetched again`, async ({
		page,
		context
	}) => {
		const key = generateSecretKey();
		const pubkey = getPublicKey(key);
		const template = {
			kind: kinds.ShortTextNote,
			tags: [],
			content: `${mode} search result for cache`
		};
		let event!: ReturnType<typeof finalizeEvent>;
		if (mode === 'past') {
			event = finalizeEvent(
				{ ...template, created_at: Math.floor(Date.now() / 1000) - 60 },
				key
			);
		}
		let searchEnabled = true;
		const liveSubscriptions: { socket: WebSocketRoute; id: string }[] = [];
		await context.route('https://**/*', (route) => route.abort());
		await context.routeWebSocket('wss://**', (socket) => socket.close());
		await context.routeWebSocket(e2eRelayUrl, (socket) => {
			socket.onMessage((message) => {
				const [type, id, ...filters] = JSON.parse(message.toString()) as [
					string,
					string,
					...Filter[]
				];
				if (type !== 'REQ') {
					return;
				}
				const searchFilter = filters.find(
					(filter) => filter.authors?.includes(pubkey) && filter.kinds?.includes(1)
				);
				if (searchEnabled && searchFilter) {
					if (mode === 'past' && searchFilter.until !== undefined) {
						socket.send(JSON.stringify(['EVENT', id, event]));
					} else if (mode === 'realtime' && searchFilter.until === undefined) {
						liveSubscriptions.push({ socket, id });
					}
				}
				socket.send(JSON.stringify(['EOSE', id]));
			});
		});
		await page.goto(`/search?q=${encodeURIComponent(`from:${nip19.npubEncode(pubkey)}`)}`);
		await page.getByRole('button', { name: 'OK', exact: true }).click();
		if (mode === 'realtime') {
			await expect.poll(() => liveSubscriptions.length).toBeGreaterThan(0);
			event = finalizeEvent(
				{ ...template, created_at: Math.floor(Date.now() / 1000) + 1 },
				key
			);
			for (const { socket, id } of liveSubscriptions) {
				socket.send(JSON.stringify(['EVENT', id, event]));
			}
		}
		const result = page.getByRole('article').filter({ hasText: event.content });
		await expect(result).toBeVisible();
		searchEnabled = false;
		await result.click();
		await expect(page).toHaveURL(/\/nevent1/);
		const destination = nip19.decode(new URL(page.url()).pathname.slice(1));
		expect(destination.type === 'nevent' && destination.data.id).toBe(event.id);
		await expect(page.getByRole('article').filter({ hasText: event.content })).toBeVisible();
	});
}
