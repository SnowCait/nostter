import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ClientSession, RemoteSignerOptions } from '@nostter/remote-signer';
import { auth } from '$lib/auth.svelte';
import { remoteSigner, remoteSignerStoragePrefix } from './remote-signer-runtime.svelte';

vi.mock('$app/environment', () => ({ browser: true }));

const { start, dispose, getSessions, constructed } = vi.hoisted(() => ({
	start: vi.fn<() => Promise<void>>(),
	dispose: vi.fn(),
	getSessions: vi.fn(),
	constructed: vi.fn<(options: RemoteSignerOptions) => void>()
}));

vi.mock('@nostter/remote-signer', () => ({
	RemoteSigner: class {
		constructor(options: RemoteSignerOptions) {
			constructed(options);
		}
		start = start;
		dispose = dispose;
		getSessions = getSessions;
	}
}));

const signer = {
	getPublicKey: async () => 'a'.repeat(64),
	signEvent: vi.fn(),
	nip44: { encrypt: vi.fn(), decrypt: vi.fn() }
};
const sessions: ClientSession[] = [{ pubkey: 'b'.repeat(64), relays: ['wss://relay.example/'] }];
const settings = { enabled: true, secretKey: '01'.repeat(32), sessions };
let storage: Map<string, string>;
let pubkey: string;
let key: string;
let accountNumber = 0;

function login(pubkey: string, withSigner = true) {
	auth.establish({
		pubkey,
		followingPubkeys: [],
		loginMethod: 'nsec',
		signer: withSigner ? signer : undefined
	});
	remoteSigner.restore();
}

beforeEach(() => {
	vi.resetAllMocks();
	start.mockResolvedValue(undefined);
	storage = new Map();
	pubkey = (++accountNumber).toString(16).padStart(64, '0');
	key = remoteSignerStoragePrefix + pubkey;
	vi.stubGlobal('window', new EventTarget());
	vi.stubGlobal('document', {});
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => storage.get(key) ?? null,
		setItem: (key: string, value: string) => storage.set(key, value),
		removeItem: (key: string) => storage.delete(key)
	});
	vi.stubGlobal('navigator', {
		locks: {
			request: async (_name: string, _options: LockOptions, callback: () => Promise<void>) =>
				callback()
		}
	});
});

afterEach(() => {
	remoteSigner.stop();
	auth.reset();
	vi.unstubAllGlobals();
});

it('preserves saved credentials on failure and retries with a new instance', async () => {
	storage.set(key, JSON.stringify(settings));
	start.mockRejectedValueOnce(new Error('private startup failure'));
	login(pubkey);

	await vi.waitFor(() => expect(remoteSigner.status).toBe('error'));
	expect(remoteSigner.enabled).toBe(true);
	expect(dispose).toHaveBeenCalledOnce();
	expect(JSON.parse(storage.get(key)!)).toEqual(settings);

	remoteSigner.retry();
	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	expect(constructed).toHaveBeenCalledTimes(2);
	expect(constructed.mock.lastCall?.[0].sessions).toEqual(sessions);
});

it('blocks startup without NIP-44 and leaves the saved settings intact', () => {
	storage.set(key, JSON.stringify(settings));
	login(pubkey, false);
	expect(remoteSigner.enabled).toBe(true);
	expect(remoteSigner.status).toBe('idle');
	expect(constructed).not.toHaveBeenCalled();
	expect(JSON.parse(storage.get(key)!)).toEqual(settings);
});

it('discards work and callbacks from a previous account without clearing its settings', async () => {
	storage.set(key, JSON.stringify(settings));
	const pending = Promise.withResolvers<void>();
	start.mockReturnValueOnce(pending.promise);
	login(pubkey);
	await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
	const previous = constructed.mock.lastCall![0];

	login('f'.repeat(64));
	expect(dispose).toHaveBeenCalledOnce();
	pending.resolve();
	previous.onSessionsChange?.([]);
	previous.onError?.(new Error('stale'));
	await new Promise<void>((resolve) => setImmediate(resolve));

	expect(remoteSigner.enabled).toBe(false);
	expect(remoteSigner.status).toBe('idle');
	expect(JSON.parse(storage.get(key)!)).toEqual(settings);
});

it.each(['disable', 'clear'] as const)(
	'does not write old credentials after %s',
	async (action) => {
		storage.set(key, JSON.stringify(settings));
		login(pubkey);
		await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
		const previous = constructed.mock.lastCall![0];

		if (action === 'disable') {
			remoteSigner.disable();
		} else {
			storage.clear();
			// Run the old callback before the browser delivers the storage event.
		}
		previous.onSessionsChange?.([]);
		expect(dispose).toHaveBeenCalledOnce();
		expect(remoteSigner.enabled).toBe(false);
		expect(storage.get(key) ?? null).toBe(
			action === 'clear' ? null : JSON.stringify({ enabled: false, sessions: [] })
		);
	}
);

it('keeps running after a request failure and releases the server after termination', async () => {
	storage.set(key, JSON.stringify(settings));
	login(pubkey);
	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	const { onError } = constructed.mock.lastCall![0];

	onError?.(new Error('request failed'));
	expect(remoteSigner.status).toBe('running');
	expect(dispose).not.toHaveBeenCalled();

	getSessions.mockImplementationOnce(() => {
		throw new Error('server is not running');
	});
	onError?.(new Error('subscription ended'));
	expect(remoteSigner.status).toBe('error');
	expect(dispose).toHaveBeenCalledOnce();
	expect(JSON.parse(storage.get(key)!)).toEqual(settings);
});
