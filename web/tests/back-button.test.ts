import { expect, test } from '@playwright/test';
import { finalizeEvent, generateSecretKey, getPublicKey, kinds, nip19, Relay } from 'nostr-tools';
import { e2eRelayUrl } from './e2e-relay-url';

const key = generateSecretKey();
const profilePath = `/${nip19.npubEncode(getPublicKey(key))}`;
const post = finalizeEvent(
	{
		kind: kinds.ShortTextNote,
		created_at: Math.floor(Date.now() / 1000),
		tags: [],
		content: 'Back button test post'
	},
	key
);
const postPath = `/${nip19.noteEncode(post.id)}`;
const otherKey = generateSecretKey();
const otherPost = finalizeEvent(
	{
		kind: kinds.ShortTextNote,
		created_at: post.created_at,
		tags: [],
		content: 'Another back button test post'
	},
	otherKey
);
const otherPostPath = `/${nip19.noteEncode(otherPost.id)}`;
const missingPostPath = `/${nip19.noteEncode('0'.repeat(64))}`;

test.beforeAll(async () => {
	const relay = await Relay.connect(e2eRelayUrl);
	try {
		await relay.publish(post);
		await relay.publish(otherPost);
	} finally {
		relay.close();
	}
});

test.beforeEach(async ({ context }) => {
	await context.route('https://**/*', (route) => route.abort());
	await context.routeWebSocket('wss://**', (socket) => socket.close());
});

test('returns to the previous page after in-app navigation', async ({ page }) => {
	await page.goto('/search');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await page.evaluate((path) => {
		const link = document.createElement('a');
		link.href = path;
		link.textContent = 'Open profile';
		document.body.append(link);
	}, profilePath);
	await page.getByRole('link', { name: 'Open profile' }).click();
	await expect(page).toHaveURL(profilePath);
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await expect(page).toHaveURL('/search');
});

test('uses the profile fallback after navigation from another origin', async ({
	page,
	context,
	baseURL
}) => {
	await context.route('https://outside.example/', (route) =>
		route.fulfill({
			contentType: 'text/html',
			body: `<a href="${baseURL}${profilePath}">Open</a>`
		})
	);
	await page.goto('https://outside.example/');
	await page.getByRole('link', { name: 'Open' }).click();
	await expect(page).toHaveURL(profilePath);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await expect(page).toHaveURL('/');
});

test('uses the profile fallback when opened directly', async ({ page }) => {
	await page.goto(profilePath);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await expect(page).toHaveURL('/');
});

test('uses the post author as the fallback when opened directly', async ({ page }) => {
	await page.goto(postPath);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await expect(page.getByText(post.content, { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await expect(page).toHaveURL(profilePath);
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await expect(page).toHaveURL('/');
});

test('updates the fallback when navigating to another post', async ({ page }) => {
	await page.goto(postPath);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await expect(page.getByText(post.content, { exact: true })).toBeVisible();
	await page.evaluate((path) => {
		const link = document.createElement('a');
		link.href = path;
		link.textContent = 'Open another post';
		link.dataset.sveltekitReplacestate = '';
		document.body.append(link);
	}, otherPostPath);
	await page.getByRole('link', { name: 'Open another post' }).click();
	await expect(page.getByText(otherPost.content, { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await expect(page).toHaveURL(`/${nip19.npubEncode(getPublicKey(otherKey))}`);
});

test('uses the root fallback when the post author is unavailable', async ({ page }) => {
	await page.goto(missingPostPath);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await expect(page).toHaveURL('/');
});

test('uses browser history when the Navigation API is unavailable', async ({ page }) => {
	await page.addInitScript(() => {
		Reflect.deleteProperty(window, 'navigation');
	});
	await page.goto('/search');
	await expect(page.evaluate(() => 'navigation' in window)).resolves.toBe(false);
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await page.evaluate((path) => {
		const link = document.createElement('a');
		link.href = path;
		link.textContent = 'Open profile';
		document.body.append(link);
	}, profilePath);
	await page.getByRole('link', { name: 'Open profile' }).click();
	await expect(page).toHaveURL(profilePath);
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await expect(page).toHaveURL('/search');
});
