import { get } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountLocalPreferences } from './AccountLocalPreferences';
import { createAccountSigner } from '$lib/features/account/application/account-signer';

const saved = new Map<string, string>();
const localStorage = {
	getItem: (key: string) => saved.get(key) ?? null,
	setItem: (key: string, value: string) => saved.set(key, value)
};
let browserWindow: EventTarget;

beforeEach(() => {
	saved.clear();
	browserWindow = new EventTarget();
	vi.stubGlobal('window', browserWindow);
	vi.stubGlobal('document', {});
	vi.stubGlobal('localStorage', localStorage);
});

afterEach(() => vi.unstubAllGlobals());

describe('getAccountLocalPreferences', () => {
	it('defaults to enabled and keeps accounts independent', () => {
		const alice = getAccountLocalPreferences('alice-store-test');
		const sameAlice = getAccountLocalPreferences('alice-store-test');
		const bob = getAccountLocalPreferences('bob-store-test');
		expect(alice).toBe(sameAlice);
		expect(get(alice).via).toBe(true);
		expect(get(bob).via).toBe(true);
		alice.update((preferences) => ({ ...preferences, via: false }));
		expect(get(alice).via).toBe(false);
		expect(get(bob).via).toBe(true);
	});

	it('normalizes stored data without a via setting and preserves explicitly disabled values', () => {
		saved.set(
			'nostter:preferences:legacy-store-test',
			JSON.stringify({
				mediaUploader: { type: 'blossom' }
			})
		);
		saved.set(
			'nostter:preferences:disabled-store-test',
			JSON.stringify({
				via: false,
				mediaUploader: { type: 'nip96', server: 'https://example.com' }
			})
		);
		expect(get(getAccountLocalPreferences('legacy-store-test'))).toEqual({
			via: true,
			mediaUploader: { type: 'blossom', server: 'https://blossom.band' }
		});
		expect(get(getAccountLocalPreferences('disabled-store-test'))).toEqual({
			via: false,
			mediaUploader: { type: 'nip96', server: 'https://example.com' }
		});
	});

	it('normalizes incoming changes from another tab', () => {
		const store = getAccountLocalPreferences('cross-tab-store-test');
		let current = get(store);
		const unsubscribe = store.subscribe((value) => (current = value));
		const notify = (newValue: object) => {
			const event = new Event('storage');
			Object.assign(event, {
				key: 'nostter:preferences:cross-tab-store-test',
				newValue: JSON.stringify(newValue)
			});
			browserWindow.dispatchEvent(event);
		};
		notify({ via: false, mediaUploader: { type: 'nip96', server: 'https://example.com' } });
		expect(current).toEqual({
			via: false,
			mediaUploader: { type: 'nip96', server: 'https://example.com' }
		});
		notify({ mediaUploader: { type: 'blossom' } });
		expect(current).toEqual({
			via: true,
			mediaUploader: { type: 'blossom', server: 'https://blossom.band' }
		});
		unsubscribe();
	});

	it('keeps an active signer synchronized until it is disposed', async () => {
		const dispose = vi.fn(async () => {});
		const rawSign = vi.fn(async (event) => ({
			...event,
			id: 'id',
			sig: 'sig',
			pubkey: 'pubkey'
		}));
		const signer = createAccountSigner(
			{ getPublicKey: async () => 'pubkey', signEvent: rawSign, dispose },
			'signer-sync-test'
		);
		const event = new Event('storage');
		Object.assign(event, {
			key: 'nostter:preferences:signer-sync-test',
			newValue: JSON.stringify({ via: false })
		});
		browserWindow.dispatchEvent(event);
		await signer.signEvent({
			kind: 1,
			created_at: 1,
			content: '',
			tags: [
				['client', 'old'],
				['t', 'test']
			]
		});
		expect(rawSign).toHaveBeenCalledWith({
			kind: 1,
			created_at: 1,
			content: '',
			tags: [['t', 'test']]
		});
		const removeListener = vi.spyOn(browserWindow, 'removeEventListener');
		await signer.dispose?.();
		expect(removeListener).toHaveBeenCalledWith('storage', expect.any(Function));
		expect(dispose).toHaveBeenCalledOnce();
	});
});
