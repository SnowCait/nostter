import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ClientSession, RemoteSignerOptions } from '@nostter/remote-signer';
import { auth } from '$lib/auth.svelte';
import { remoteSigner } from './remote-signer-runtime.svelte';
import {
	clearRemoteSignerSettings,
	remoteSignerDb,
	type RemoteSignerSettings
} from './remote-signer-settings';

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

function failSessionSave(rejectDeletion: boolean) {
	const deletion = Promise.withResolvers<void>();
	const onUpdate = () => {
		throw new Error('private write failure');
	};
	const onDelete = () => {
		deletion.resolve();
		if (rejectDeletion) {
			throw new Error('private deletion failure');
		}
	};
	accounts.hook('updating', onUpdate);
	accounts.hook('deleting', onDelete);
	const lock = `nostter:remote-signer:${pubkey}`;
	const handoff = navigator.locks.request(lock, () => accounts.get(pubkey));
	const { onSessionsChange } = constructed.mock.lastCall![0];
	onSessionsChange?.([]);
	onSessionsChange?.([{ pubkey: 'c'.repeat(64), relays: [] }]);
	return {
		deletionAttempted: deletion.promise,
		handoff,
		allowDeletion: () => (rejectDeletion = false),
		cleanup() {
			accounts.hook('updating').unsubscribe(onUpdate);
			accounts.hook('deleting').unsubscribe(onDelete);
		}
	};
}

it('releases the running lock after deleting credentials that failed to save', async () => {
	login(pubkey);
	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	const failure = failSessionSave(false);
	try {
		expect(await failure.handoff).toBeUndefined();
		expect(dispose).toHaveBeenCalledOnce();
		expect(remoteSigner.enabled).toBe(false);
		expect(remoteSigner.status).toBe('idle');
		expect(constructed).toHaveBeenCalledOnce();
	} finally {
		failure.cleanup();
	}
});

it('retains the lock when deletion fails and retries deletion without restarting', async () => {
	login(pubkey);
	await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
	const failure = failSessionSave(true);
	try {
		await failure.deletionAttempted;
		expect(await accounts.get(pubkey)).toEqual(settings);
		expect(dispose).toHaveBeenCalledOnce();
		expect(remoteSigner.status).toBe('error');
		const { pending } = await navigator.locks.query();
		expect(pending).toContainEqual(
			expect.objectContaining({ name: `nostter:remote-signer:${pubkey}` })
		);

		failure.allowDeletion();
		remoteSigner.retry();
		expect(await failure.handoff).toBeUndefined();
		expect(remoteSigner.enabled).toBe(false);
		expect(remoteSigner.status).toBe('idle');
		expect(constructed).toHaveBeenCalledOnce();
	} finally {
		failure.cleanup();
	}
});

it.each(['replacement', 'logout'] as const)(
	'keeps a failed account locked after switching until %s clears its credentials',
	async (action) => {
		login(pubkey);
		await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
		const failure = failSessionSave(true);
		try {
			const stopping = remoteSigner.stop();
			await failure.deletionAttempted;
			await stopping;
			const nextAccount = 'f'.repeat(64);
			await accounts.put({ ...settings, pubkey: nextAccount });
			login(nextAccount);
			await vi.waitFor(() => expect(remoteSigner.status).toBe('running'));
			expect(constructed).toHaveBeenCalledTimes(2);

			const { pending } = await navigator.locks.query();
			expect(pending).toContainEqual(
				expect.objectContaining({ name: `nostter:remote-signer:${pubkey}` })
			);

			if (action === 'replacement') {
				const replacement = { ...settings, secretKey: '03'.repeat(32), sessions: [] };
				failure.allowDeletion();
				await remoteSignerDb.transaction('rw', accounts, async () => {
					await accounts.delete(pubkey);
					await accounts.add(replacement);
				});
				expect(await failure.handoff).toEqual(replacement);
				expect(remoteSigner.status).toBe('running');
			} else {
				await remoteSigner.stop();
				auth.reset();
				failure.allowDeletion();
				await clearRemoteSignerSettings();
				expect(await failure.handoff).toBeUndefined();
			}
		} finally {
			failure.cleanup();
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
