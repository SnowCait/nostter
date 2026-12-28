import { expect, test } from '@playwright/test';
import {
	finalizeEvent,
	generateSecretKey,
	kinds,
	matchFilters,
	nip19,
	type Filter
} from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

test('navigates to an uncached profile without waiting for its metadata and reuses cached profiles', async ({
	page,
	context
}) => {
	const metadata = (name: string) =>
		finalizeEvent(
			{
				kind: kinds.Metadata,
				created_at: Math.floor(Date.now() / 1000),
				tags: [],
				content: JSON.stringify({ name })
			},
			generateSecretKey()
		);
	const alice = metadata('Alice');
	const bob = metadata('Bob');
	const alicePath = '/' + nip19.npubEncode(alice.pubkey);
	const bobPath = '/' + nip19.npubEncode(bob.pubkey);
	let bobAvailable = false;
	const pendingBob: (() => void)[] = [];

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
			if (matchFilters(filters, alice)) {
				socket.send(JSON.stringify(['EVENT', id, alice]));
			}
			if (matchFilters(filters, bob)) {
				const deliver = () => {
					socket.send(JSON.stringify(['EVENT', id, bob]));
					socket.send(JSON.stringify(['EOSE', id]));
				};
				if (!bobAvailable) {
					pendingBob.push(deliver);
				} else {
					deliver();
				}
			} else {
				socket.send(JSON.stringify(['EOSE', id]));
			}
		});
	});

	await page.goto(alicePath);
	const header = page.getByRole('heading', { level: 1 });
	await expect(header).toHaveText('Alice');
	await expect(page).toHaveTitle('nostter - Alice');
	const consent = page.getByRole('button', { name: 'OK', exact: true });
	if (await consent.isVisible()) {
		await consent.click();
	}

	async function navigate(path: string) {
		await page.evaluate((path) => {
			const link = document.createElement('a');
			link.href = path;
			link.id = 'profile-test-link';
			link.textContent = 'Navigate to profile';
			document.body.prepend(link);
		}, path);
		await page.getByRole('link', { name: 'Navigate to profile' }).click();
		await expect(page).toHaveURL(path);
		await page.evaluate(() => document.getElementById('profile-test-link')?.remove());
	}

	await navigate(bobPath);
	await expect.poll(() => pendingBob.length).toBeGreaterThan(0);
	await expect(header).not.toHaveText('Bob');
	bobAvailable = true;
	for (const deliver of pendingBob) {
		deliver();
	}
	await expect(header).toHaveText('Bob');
	await expect(page).toHaveTitle('nostter - Bob');

	await navigate(bobPath + '/followers');
	await expect(page).toHaveTitle('nostter - Followers');
	await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
		'content',
		'nostter - Bob'
	);

	await navigate(alicePath);
	await expect(header).toHaveText('Alice');
	await expect(page).toHaveTitle('nostter - Alice');
});
