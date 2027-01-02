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
import { expectImageReady } from './image-ready';

const key = new Uint8Array(32).fill(3);
const pubkey = getPublicKey(key);
const createdAt = 1735689600;
const picture = 'https://profile-images.example/avatar.svg';
// Fixed signed event so the displayed signature is stable across screenshot runs.
const note: Event = {
	kind: kinds.ShortTextNote,
	created_at: createdAt,
	tags: [],
	content: 'Developer details example.',
	pubkey,
	id: 'fe92ddd0e9bab2bff9626e154f4c81ee19a7a96be581b97848d93b0b0827d035',
	sig: '7863198a8e446552b495543e4bf2825c40ae8329ce9f2a16b39e71900615f59d4d70316e0ea5b673ad9319b7ce54691136bf445a4ddb73dbb814e47da1f973e1'
};
const metadata = finalizeEvent(
	{
		kind: kinds.Metadata,
		created_at: createdAt,
		tags: [],
		content: JSON.stringify({ name: 'Sample author', picture })
	},
	key
);

test.use({ timezoneId: 'UTC', serviceWorkers: 'block', trace: 'retain-on-failure' });

test('developer details stay within the post on the thread and profile pages', async ({
	page,
	context
}, testInfo) => {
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
			const [type, id, ...filters] = JSON.parse(message.toString()) as [
				string,
				string,
				...Filter[]
			];
			if (type !== 'REQ') {
				return;
			}
			for (const event of [note, metadata]) {
				if (matchFilters(filters, event)) {
					socket.send(JSON.stringify(['EVENT', id, event]));
				}
			}
			socket.send(JSON.stringify(['EOSE', id]));
		});
	});
	await page.addInitScript((login) => {
		localStorage.setItem('nostter:login', login);
		localStorage.setItem('nostter:preference:developer-mode', 'true');
	}, nip19.nsecEncode(key));

	await page.goto(`/${nip19.noteEncode(note.id)}`);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await page.clock.setFixedTime(new Date('2025-01-01T00:10:00Z'));

	for (const [name, path] of [
		['thread', `/${nip19.noteEncode(note.id)}`],
		['profile', `/${nip19.npubEncode(pubkey)}`]
	]) {
		await page.goto(path);
		const post = page.getByRole('article').filter({ hasText: note.content });
		await expect(post.getByText('Sample author', { exact: true }).first()).toBeVisible();
		await expectImageReady(post.locator('img').first());
		await post.getByRole('button', { name: 'Menu', exact: true }).click();
		await page.getByRole('menuitem', { name: 'Details', exact: true }).click();
		const panel = post.locator('.develop');
		await expect(panel.getByText(nip19.noteEncode(note.id), { exact: true })).toBeVisible();
		await expect(panel.getByRole('heading', { name: 'Event JSON' })).toBeVisible();
		await expect(panel.getByRole('heading', { name: 'User JSON' })).toBeVisible();
		// The trace alone does not record whether scrolling disabled pointer events or
		// whether the native disclosure was toggled and subsequently replaced.
		const stopDiagnostics = await panel.locator('details').evaluateHandle((details) => {
			const summary = details.querySelector('summary')!;
			const controller = new AbortController();
			const startedAt = performance.now();
			function record(type: string, event?: globalThis.Event, previousOpen?: boolean) {
				console.debug(
					'[Code Points diagnostics]',
					JSON.stringify({
						elapsedMs: performance.now() - startedAt,
						type,
						target: event?.target instanceof Element ? event.target.tagName : undefined,
						onSummary: event?.target instanceof Node && summary.contains(event.target),
						defaultPrevented: event?.defaultPrevented,
						connected: details.isConnected,
						open: details.hasAttribute('open'),
						previousOpen,
						scrollY: window.scrollY,
						pointerEvents: getComputedStyle(summary).pointerEvents,
						summaryRect: summary.getBoundingClientRect().toJSON()
					})
				);
			}
			const options = { capture: true, signal: controller.signal };
			for (const type of ['scroll', 'pointerdown', 'pointerup', 'click', 'toggle']) {
				window.addEventListener(type, (event) => record(type, event), options);
			}
			window.addEventListener('click', (event) => record('click bubble', event), {
				signal: controller.signal
			});
			const observer = new MutationObserver((mutations) => {
				for (const mutation of mutations) {
					record('open mutation', undefined, mutation.oldValue !== null);
				}
			});
			observer.observe(details, { attributeFilter: ['open'], attributeOldValue: true });
			record('before click');
			return () => {
				record('after click');
				observer.disconnect();
				controller.abort();
			};
		});
		try {
			await panel.getByText('Code Points', { exact: true }).click();
			await expect(panel.locator('details')).toHaveAttribute('open', '');
		} finally {
			// The page may have navigated or closed on failure. Do not mask the original error.
			await stopDiagnostics
				.evaluate((stop) => stop())
				.catch((error) => {
					console.warn('Could not collect final Code Points diagnostics', error);
				});
			await stopDiagnostics.dispose();
		}

		// Long IDs must wrap inside the panel instead of clipping or widening the page.
		await expect
			.poll(() => panel.evaluate((element) => element.scrollWidth <= element.clientWidth))
			.toBe(true);
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						document.documentElement.scrollWidth <= document.documentElement.clientWidth
				)
			)
			.toBe(true);
		// JSON preserves the full value and can scroll independently of the panel.
		await expect(panel.locator('code').first()).toHaveText(JSON.stringify(note, null, 2));

		const screen = testInfo.project.name.slice('screenshots-'.length);
		if (name === 'profile') {
			await expectImageReady(page.locator('main .picture img').first());
		}
		const viewport = page.viewportSize()!;
		const height = await page.evaluate(() => document.documentElement.scrollHeight);
		await page.setViewportSize({
			width: viewport.width,
			height: Math.max(viewport.height, height)
		});
		await page.evaluate(() => window.scrollTo(0, 0));
		await expect(panel).toBeInViewport({ ratio: 1 });
		await page.screenshot({
			path: resolve(
				testInfo.project.outputDir,
				'ui-screenshots',
				'developer',
				`${name}-details.${screen}.png`
			),
			animations: 'disabled'
		});
		await page.setViewportSize(viewport);
	}
});
