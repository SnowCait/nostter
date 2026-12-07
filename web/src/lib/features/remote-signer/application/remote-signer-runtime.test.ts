import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ClientSession, RemoteSignerOptions } from '@nostter/remote-signer';
import { auth } from '$lib/auth.svelte';
import { remoteSigner } from './remote-signer-runtime.svelte';
import { remoteSignerDb } from './remote-signer-settings';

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
const settings = { pubkey, secretKey: '01'.repeat(32), sessions };

async function login(pubkey: string, withSigner = true) {
	await remoteSigner.stop();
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
	getSessions.mockReturnValue(sessions);
	await accounts.put(settings);
});

afterEach(async () => {
	vi.restoreAllMocks();
	await remoteSigner.stop();
	auth.reset();
	await accounts.clear();
});

it('preserves stored credentials on startup failure and retries with a new instance', async () => {
	const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
	start.mockRejectedValueOnce(new Error('private startup failure'));
	await login(pubkey);

	await vi.waitFor(() => expect(remoteSigner.status).toBe('error'));
	expect(remoteSigner.enabled).toBe(true);
	expect(dispose).toHaveBeenCalledOnce();
	expect(errorLog).toHaveBeenCalledWith('[remote signer] Failed to start server');
	expect(await accounts.get(pubkey)).toEqual(settings);

	remoteSigner.retry();
	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	expect(constructed).toHaveBeenCalledTimes(2);
	expect(constructed.mock.lastCall?.[0].sessions).toEqual(sessions);
	expect(remoteSigner.sessions).toEqual(sessions);
	await remoteSigner.stop();
	expect(remoteSigner.sessions).toEqual([]);
});

it('requires NIP-44 even when a record exists for the account', async () => {
	await login(pubkey, false);
	await vi.waitFor(() => expect(remoteSigner.enabled).toBe(true));
	expect(remoteSigner.status).toBe('idle');
	expect(constructed).not.toHaveBeenCalled();
	expect(await accounts.get(pubkey)).toEqual(settings);
});

it('ignores stale startup and callbacks after switching accounts', async () => {
	const pending = Promise.withResolvers<void>();
	start.mockReturnValueOnce(pending.promise);
	await login(pubkey);
	await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
	const previous = constructed.mock.lastCall![0];

	const nextAccount = 'f'.repeat(64);
	await accounts.put({ ...settings, pubkey: nextAccount, sessions: [] });
	getSessions.mockReturnValue([]);
	await login(nextAccount);
	expect(dispose).toHaveBeenCalledOnce();
	pending.resolve();
	previous.onError?.(new Error('stale'));

	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	previous.onSessionsChange?.([{ pubkey: 'c'.repeat(64), relays: ['wss://other.example/'] }]);
	expect(constructed).toHaveBeenCalledTimes(2);
	expect(remoteSigner.sessions).toEqual([]);
	expect(await accounts.get(pubkey)).toEqual(settings);
	expect(await accounts.get(nextAccount)).toEqual({
		...settings,
		pubkey: nextAccount,
		sessions: []
	});
});

it('saves accepted snapshots in order before handing the running lock to a successor', async () => {
	await login(pubkey);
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
	await login(pubkey);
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

it.each([false, true])(
	'stops and releases the lock after a failed save (deletion fails: %s)',
	async (rejectDeletion) => {
		await login(pubkey);
		await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
		const onUpdate = vi.fn().mockImplementationOnce(() => {
			throw new Error('private write failure');
		});
		const onDelete = vi.fn(() => {
			if (rejectDeletion) {
				throw new Error('private deletion failure');
			}
		});
		accounts.hook('updating', onUpdate);
		accounts.hook('deleting', onDelete);
		try {
			const handoff = navigator.locks.request(`nostter:remote-signer:${pubkey}`, () =>
				accounts.get(pubkey)
			);
			const { onSessionsChange } = constructed.mock.lastCall![0];
			onSessionsChange?.([]);
			onSessionsChange?.([{ pubkey: 'c'.repeat(64), relays: [] }]);

			const saved = await handoff;
			expect(onDelete).toHaveBeenCalledOnce();
			expect(dispose).toHaveBeenCalledOnce();
			expect(remoteSigner.status).toBe('error');
			expect(constructed).toHaveBeenCalledOnce();
			expect(saved === undefined).toBe(!rejectDeletion);
		} finally {
			accounts.hook('updating').unsubscribe(onUpdate);
			accounts.hook('deleting').unsubscribe(onDelete);
		}
	}
);

it('keeps running after a request failure and stops after subscription termination', async () => {
	const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
	await login(pubkey);
	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	const { onError } = constructed.mock.lastCall![0];

	onError?.(new Error('request failed'));
	expect(errorLog).toHaveBeenCalledWith('[remote signer] Server error:', 'request failed');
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

it('keeps label and session changes ordered and drops labels when a client is removed', async () => {
	await login(pubkey);
	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	const client = sessions[0].pubkey;
	const { onSessionsChange } = constructed.mock.lastCall![0];
	const changed = [{ pubkey: client, relays: ['wss://new.example/'] }];

	const setting = remoteSigner.setLabel(client, '  My phone  ');
	onSessionsChange?.(changed);
	await setting;
	expect(remoteSigner.getLabel(client)).toBe('My phone');
	await vi.waitFor(async () =>
		expect(await accounts.get(pubkey)).toEqual({
			...settings,
			sessions: changed,
			labels: { [client]: 'My phone' }
		})
	);

	await remoteSigner.setLabel(client, 'Tablet');
	expect(remoteSigner.getLabel(client)).toBe('Tablet');
	await remoteSigner.setLabel(client, '   ');
	expect(remoteSigner.getLabel(client)).toBeUndefined();
	await remoteSigner.setLabel(client, 'Tablet');

	const release = Promise.withResolvers<void>();
	const acquired = Promise.withResolvers<void>();
	const held = remoteSignerDb.transaction('rw', accounts, () => {
		acquired.resolve();
		return Dexie.waitFor(release.promise);
	});
	await acquired.promise;

	const labelBeforeRemovalWrite = vi.fn();
	const onUpdate = (changes: Partial<typeof settings>) => {
		if (changes.sessions?.length === 0) {
			labelBeforeRemovalWrite(remoteSigner.getLabel(client));
		}
	};
	accounts.hook('updating', onUpdate);
	const pending = remoteSigner.setLabel(client, 'Old client label');
	try {
		onSessionsChange?.(sessions);
		onSessionsChange?.([]);
		expect(remoteSigner.getLabel(client)).toBeUndefined();

		onSessionsChange?.(changed);
		expect(remoteSigner.sessions).toEqual(changed);
		expect(remoteSigner.getLabel(client)).toBeUndefined();

		release.resolve();
		await pending;
		expect(remoteSigner.getLabel(client)).toBeUndefined();
		await vi.waitFor(async () =>
			expect(await accounts.get(pubkey)).toEqual({
				...settings,
				sessions: changed,
				labels: {}
			})
		);
		expect(labelBeforeRemovalWrite).toHaveBeenCalledExactlyOnceWith(undefined);
		expect(remoteSigner.getLabel(client)).toBeUndefined();
		expect(remoteSigner.status).toBe('running');
	} finally {
		release.resolve();
		await held;
		await pending;
		await remoteSigner.stop();
		accounts.hook('updating').unsubscribe(onUpdate);
	}
});

it('preserves sessions and accepts subsequent writes after a label save fails', async () => {
	await login(pubkey);
	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	const client = sessions[0].pubkey;
	const onUpdate = vi.fn().mockImplementationOnce(() => {
		throw new Error('private write failure');
	});
	accounts.hook('updating', onUpdate);
	try {
		await expect(remoteSigner.setLabel(client, 'My phone')).rejects.toThrow();
		expect(remoteSigner.getLabel(client)).toBeUndefined();
		expect(remoteSigner.status).toBe('running');
		expect(dispose).not.toHaveBeenCalled();
		expect(await accounts.get(pubkey)).toEqual(settings);
		await remoteSigner.setLabel(client, 'Tablet');
		expect(await accounts.get(pubkey)).toEqual({ ...settings, labels: { [client]: 'Tablet' } });
	} finally {
		accounts.hook('updating').unsubscribe(onUpdate);
	}
});
