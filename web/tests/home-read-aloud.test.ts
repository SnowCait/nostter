import { expect, test, type WebSocketRoute } from '@playwright/test';
import { finalizeEvent, generateSecretKey, getPublicKey, kinds, nip19 } from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';
import { expectLoggedInHome } from './login-helpers';

test('reads new home posts after enabling and continues during navigation until stopped', async ({
	page,
	context
}) => {
	const key = generateSecretKey();
	const pubkey = getPublicKey(key);
	let homeSubscription: { socket: WebSocketRoute; id: string } | undefined;
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await context.routeWebSocket(e2eRelayUrl, (socket) => {
		socket.onMessage((message) => {
			const [type, id, ...filters] = JSON.parse(message.toString());
			if (type !== 'REQ') {
				return;
			}
			if (
				filters.some(
					(filter: {
						kinds?: number[];
						authors?: string[];
						since?: number;
						until?: number;
					}) =>
						filter.kinds?.includes(kinds.ShortTextNote) &&
						filter.authors?.includes(pubkey) &&
						filter.since !== undefined &&
						filter.until === undefined
				)
			) {
				homeSubscription = { socket, id };
			}
			socket.send(JSON.stringify(['EOSE', id]));
		});
	});
	await page.addInitScript((login) => {
		localStorage.setItem('nostter:login', login);
		const state = { spoken: [] as string[], cancelled: 0 };
		Object.assign(window, { readAloudTest: state });
		Object.defineProperty(window, 'speechSynthesis', {
			configurable: true,
			value: {
				speak: (utterance: SpeechSynthesisUtterance) => state.spoken.push(utterance.text),
				cancel: () => state.cancelled++
			}
		});
		Object.defineProperty(window, 'SpeechSynthesisUtterance', {
			configurable: true,
			value: class {
				constructor(public text: string) {}
			}
		});
	}, nip19.nsecEncode(key));
	await page.goto('/home');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await expectLoggedInHome(page, pubkey);
	await expect.poll(() => homeSubscription).toBeDefined();
	await page.getByRole('button', { name: 'Filter', exact: true }).click();
	const checkbox = page.getByRole('checkbox', { name: 'Read aloud' });
	await expect(checkbox).not.toBeChecked();
	await checkbox.check();

	const publish = (content: string) => {
		const event = finalizeEvent(
			{
				kind: kinds.ShortTextNote,
				created_at: Math.floor(Date.now() / 1000),
				tags: [],
				content
			},
			key
		);
		homeSubscription?.socket.send(JSON.stringify(['EVENT', homeSubscription.id, event]));
	};
	const spoken = () =>
		page.evaluate(
			() =>
				(window as unknown as { readAloudTest: { spoken: string[] } }).readAloudTest.spoken
		);
	publish('First post');
	await expect.poll(spoken).toEqual([expect.stringMatching(/。First post$/)]);
	await page.getByRole('navigation').getByRole('link', { name: 'Public', exact: true }).click();
	await expect(page).toHaveURL('/public');
	publish('Second post');
	await expect
		.poll(spoken)
		.toEqual([expect.stringMatching(/。First post$/), expect.stringMatching(/。Second post$/)]);
	await page.getByRole('navigation').getByRole('link', { name: 'Home', exact: true }).click();
	await page.getByRole('button', { name: 'Filter', exact: true }).click();
	await expect(checkbox).toBeChecked();
	await checkbox.uncheck();
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					(window as unknown as { readAloudTest: { cancelled: number } }).readAloudTest
						.cancelled
			)
		)
		.toBe(1);
	await page.reload();
	await page.getByRole('button', { name: 'Filter', exact: true }).click();
	await expect(checkbox).not.toBeChecked();
});
