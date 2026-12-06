import { expect, test } from '@playwright/test';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';

test('production verification worker accepts valid events and rejects invalid ones', async ({
	page
}) => {
	const event = finalizeEvent(
		{ kind: 1, created_at: 1700000000, tags: [], content: 'verification test' },
		generateSecretKey()
	);
	const workerPromise = page.waitForEvent('worker');
	await page.goto('/');
	const worker = await workerPromise;
	const results = await page.evaluate(
		async ({ url, event }) => {
			const worker = new Worker(url, { type: 'module' });
			const verify = (event: object, reqId: number) =>
				new Promise<boolean>((resolve, reject) => {
					worker.onerror = reject;
					worker.onmessage = (message) => resolve(message.data.ok);
					worker.postMessage({ reqId, event });
				});
			const results = [
				await verify(event, 1),
				await verify({ ...event, content: 'tampered' }, 2),
				await verify({ ...event, sig: '0'.repeat(128) }, 3)
			];
			worker.terminate();
			return results;
		},
		{ url: worker.url(), event }
	);
	expect(results).toEqual([true, false, false]);
});
