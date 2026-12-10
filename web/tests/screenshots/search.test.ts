import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page, context }, testInfo) => {
	await context.route('https://**/*', (route) => route.abort());
	await context.routeWebSocket('**', (socket) => socket.close());
	await page.addInitScript((developerMode) => {
		localStorage.setItem(
			'nostter:search:history',
			JSON.stringify(['mountain photos', 'nostr news'])
		);
		localStorage.setItem('nostter:preference:developer-mode', String(developerMode));
	}, testInfo.title === 'generated-filter');
	await page.goto('/search');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Search', exact: true })).toBeVisible();
	await expect(page.getByRole('combobox', { name: 'Search keywords' })).toBeVisible();
});

test.afterEach(async ({ page }, testInfo) => {
	if (testInfo.status !== 'passed') {
		return;
	}
	const screen = testInfo.project.name.slice('screenshots-'.length);
	await page.mouse.move(0, 0);
	await page.screenshot({
		path: resolve(
			testInfo.project.outputDir,
			'ui-screenshots',
			'search',
			`${testInfo.title}.${screen}.png`
		),
		fullPage: false,
		animations: 'disabled'
	});
});

test('initial', async ({ page }) => {
	await expect(page.getByRole('button', { name: 'Search options' })).toHaveAttribute(
		'aria-expanded',
		'false'
	);
	await expect(page.locator('#search-options')).toBeHidden();
});

test('options', async ({ page }) => {
	await page.getByRole('button', { name: 'Search options' }).click();
	await expect(page.getByRole('button', { name: 'Search options' })).toHaveAttribute(
		'aria-expanded',
		'true'
	);
	await expect(page.getByText('From (author)')).toBeVisible();
	await expect(page.getByText('To (mention)')).toBeVisible();
});

test('history', async ({ page }) => {
	await page.getByRole('combobox', { name: 'Search keywords' }).click();
	await page.keyboard.press('ArrowDown');
	await expect(page.getByText('mountain photos', { exact: true })).toBeVisible();
	await expect(page.getByText('nostr news', { exact: true })).toBeVisible();
});

test('generated-filter', async ({ page }) => {
	await page.getByRole('combobox', { name: 'Search keywords' }).fill('mountains');
	await page.getByText('Generated REQ Filter').click();
	await expect(page.locator('.dev-filter code')).toContainText('"search": "mountains"');
	await expect(page.locator('.dev-filter code')).toContainText('"kinds":');
});
