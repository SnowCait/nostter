import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ClientSession, RemoteSignerOptions } from '@nostter/remote-signer';
import { auth } from '$lib/auth.svelte';
import { remoteSigner } from './remote-signer-runtime.svelte';
import { remoteSignerDb, type RemoteSignerSettings } from './remote-signer-settings';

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

const pubkey = 'a'.repeat(64);
const signer = {
	getPublicKey: async () => pubkey,
	signEvent: vi.fn(),
	nip44: { encrypt: vi.fn(), decrypt: vi.fn() }
};
const sessions: ClientSession[] = [{ pubkey: 'b'.repeat(64), relays: ['wss://relay.example/'] }];
const { accounts } = remoteSignerDb;
let settings: RemoteSignerSettings;
let keyNumber = 0;

function login(pubkey: string, withSigner = true) {
	auth.establish({
		pubkey,
		followingPubkeys: [],
		loginMethod: 'nsec',
		signer: withSigner ? signer : undefined
	});
	remoteSigner.restore();
}

beforeEach(async () => {
	vi.resetAllMocks();
	start.mockResolvedValue(undefined);
	settings = { pubkey, secretKey: (++keyNumber).toString(16).padStart(64, '0'), sessions };
	await accounts.put(settings);
});

afterEach(async () => {
	await remoteSigner.stop();
	auth.reset();
	await accounts.clear();
});

it('preserves stored credentials on startup failure and retries with a new instance', async () => {
	start.mockRejectedValueOnce(new Error('private startup failure'));
	login(pubkey);

	await vi.waitFor(() => expect(remoteSigner.status).toBe('error'));
	expect(remoteSigner.enabled).toBe(true);
	expect(dispose).toHaveBeenCalledOnce();
	expect(await accounts.get(pubkey)).toEqual(settings);

	remoteSigner.retry();
	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	expect(constructed).toHaveBeenCalledTimes(2);
	expect(constructed.mock.lastCall?.[0].sessions).toEqual(sessions);
});

it('requires NIP-44 even when a record exists for the account', async () => {
	login(pubkey, false);
	await vi.waitFor(() => expect(remoteSigner.enabled).toBe(true));
	expect(remoteSigner.status).toBe('idle');
	expect(constructed).not.toHaveBeenCalled();
	expect(await accounts.get(pubkey)).toEqual(settings);
});

it('ignores stale startup and callbacks after switching accounts', async () => {
	const pending = Promise.withResolvers<void>();
	start.mockReturnValueOnce(pending.promise);
	login(pubkey);
	await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
	const previous = constructed.mock.lastCall![0];

	const nextAccount = 'f'.repeat(64);
	await accounts.put({ ...settings, pubkey: nextAccount, sessions: [] });
	login(nextAccount);
	expect(dispose).toHaveBeenCalledOnce();
	pending.resolve();
	previous.onSessionsChange?.([]);
	previous.onError?.(new Error('stale'));

	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	expect(constructed).toHaveBeenCalledTimes(2);
	expect(await accounts.get(pubkey)).toEqual(settings);
	expect(await accounts.get(nextAccount)).toEqual({
		...settings,
		pubkey: nextAccount,
		sessions: []
	});
});

it('saves accepted snapshots in order before handing the running lock to a successor', async () => {
	login(pubkey);
	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	const { onSessionsChange } = constructed.mock.lastCall![0];
	const release = Promise.withResolvers<void>();
	const acquired = Promise.withResolvers<void>();
	const held = remoteSignerDb.transaction('rw', accounts, () => {
		acquired.resolve();
		return Dexie.waitFor(release.promise);
	});
	await acquired.promise;

	const takeOver = vi.fn(() => accounts.get(pubkey));
	const next = navigator.locks.request(`nostter:remote-signer:${pubkey}`, takeOver);
	onSessionsChange?.([...sessions, { pubkey: 'c'.repeat(64), relays: [] }]);
	onSessionsChange?.([]);
	const stopping = remoteSigner.stop();
	expect(dispose).toHaveBeenCalledOnce();
	expect(takeOver).not.toHaveBeenCalled();

	release.resolve();
	await held;
	await stopping;
	expect(await next).toEqual({ ...settings, sessions: [] });
});

it('does not write a pending snapshot to a replacement communication key', async () => {
	login(pubkey);
	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	const replacement = { ...settings, secretKey: '02'.repeat(32), sessions: [] };
	const replaced = remoteSignerDb.transaction('rw', accounts, async () => {
		await accounts.delete(pubkey);
		await accounts.add(replacement);
	});
	constructed.mock.lastCall![0].onSessionsChange?.(sessions);
	const stopping = remoteSigner.stop();

	await replaced;
	await stopping;
	expect(await accounts.get(pubkey)).toEqual(replacement);
});

it.each([true, false])(
	'stops when a session snapshot fails and refuses a stale restart (deletion available: %s)',
	async (canDelete) => {
		login(pubkey);
		await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
		const onUpdate = () => {
			throw new Error('private write failure');
		};
		const onDelete = () => {
			throw new Error('private deletion failure');
		};
		accounts.hook('updating', onUpdate);
		if (!canDelete) {
			accounts.hook('deleting', onDelete);
		}
		try {
			const { onSessionsChange } = constructed.mock.lastCall![0];
			onSessionsChange?.([]);
			onSessionsChange?.([{ pubkey: 'c'.repeat(64), relays: [] }]);
			const handoff = await navigator.locks.request(`nostter:remote-signer:${pubkey}`, () =>
				accounts.get(pubkey)
			);
			expect(remoteSigner.status).toBe('error');
			expect(dispose).toHaveBeenCalledOnce();
			expect(handoff).toEqual(canDelete ? undefined : settings);

			remoteSigner.retry();
			if (canDelete) {
				await vi.waitFor(() => expect(remoteSigner.enabled).toBe(false));
			} else {
				await vi.waitFor(() => expect(remoteSigner.status).toBe('error'));
			}
			expect(constructed).toHaveBeenCalledOnce();
		} finally {
			accounts.hook('updating').unsubscribe(onUpdate);
			accounts.hook('deleting').unsubscribe(onDelete);
		}
	}
);

it('keeps running after a request failure and stops after subscription termination', async () => {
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
	expect(await accounts.get(pubkey)).toEqual(settings);
});
