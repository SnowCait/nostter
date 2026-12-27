import { test } from '@playwright/test';
import { getPublicKey, nip19 } from 'nostr-tools';
import QRCode from 'qrcode';

test('opens a profile from a QR code image', async ({ page, context }) => {
	const npub = nip19.npubEncode(getPublicKey(new Uint8Array(32).fill(1)));
	const buffer = await QRCode.toBuffer(`nostr:${npub}`, { width: 300 });
	await context.routeWebSocket('wss://**', (socket) => socket.close());
	await page.goto('/qrcode');
	await page.getByRole('button', { name: 'OK', exact: true }).click();
	await page.getByText('Scan an Image File', { exact: true }).click();
	await Promise.all([
		page.waitForURL(`/${npub}`),
		page.locator('#scanner input[type="file"]').setInputFiles({
			name: 'profile.png',
			mimeType: 'image/png',
			buffer
		})
	]);
});
