import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { nip19 } from 'nostr-tools';
import { e2eRelayUrl } from '../e2e-relay-url';
import { expectSigningSession } from '../login-helpers';
import { expectRobohashReady } from './image-ready';

test.use({ timezoneId: 'UTC', serviceWorkers: 'block' });

test('poll composer', async ({ page, context }, testInfo) => {
	await context.route('https://**/*', (route) => route.abort());
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await context.routeWebSocket(e2eRelayUrl, (socket) => {
		socket.onMessage((message) => {
			const [type, id] = JSON.parse(message.toString());
			if (type === 'REQ') {
				socket.send(JSON.stringify(['EOSE', id]));
			}
		});
	});
	await page.addInitScript(
		(login) => localStorage.setItem('nostter:login', login),
		nip19.nsecEncode(new Uint8Array(32).fill(61))
	);
	await page.goto('/public');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await expectSigningSession(page);
	await page.getByRole('banner').getByRole('button', { name: 'Post', exact: true }).click();
	const composer = page.locator('.note-composer');
	await composer.getByRole('button', { name: 'Options' }).click();
	await composer.getByRole('checkbox', { name: 'Create poll' }).check();
	await composer.getByPlaceholder('Poll question').fill('What should we have for lunch?');
	await composer.getByLabel('Option 1', { exact: true }).fill('Pizza');
	await composer.getByLabel('Option 2', { exact: true }).fill('Pasta');
	await composer.getByLabel('End date and time').fill('2099-01-01T12:00');
	await composer.getByLabel('Response relays', { exact: true }).fill('wss://relay.example.org/');
	await expect(composer.getByRole('button', { name: 'Post', exact: true })).toBeEnabled();
	await expectRobohashReady(composer.locator('canvas').first());
	await composer.locator('xpath=ancestor::dialog').evaluate((dialog) => dialog.scrollTo(0, 0));
	await page.mouse.move(0, 0);
	const screen = testInfo.project.name.slice('screenshots-'.length);
	await page.screenshot({
		path: resolve(
			testInfo.project.outputDir,
			'ui-screenshots',
			'post',
			`poll-composer.${screen}.light.png`
		),
		animations: 'disabled'
	});
});
