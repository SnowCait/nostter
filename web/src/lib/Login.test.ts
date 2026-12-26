import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationVisibility } from './preferences/NotificationVisibility.svelte';
import {
	applyKindMuteInitialization,
	isKindMutedPubkey
} from './features/mute/application/kind-mute-runtime.svelte';
import { prepareKindMuteState } from './features/mute/domain/mute-state';

const {
	loadFolloweesOfFollowees,
	notificationVisibility,
	prepareAccountInitialization,
	applyAccountInitialization,
	loadedEvents,
	fetchEvents,
	fetchRelays,
	loadFolloweesMetadataCache,
	restoreRemoteSigner,
	stopRemoteSigner,
	clearRemoteSignerSettings,
	storageClear,
	storageGet,
	establishBunkerConnection,
	browserGetPublicKey,
	privateGetPublicKey,
	browserCapabilities,
	browserSignerInstances,
	privateSignerInstances,
	remoteSigner,
	waitNostr,
	setDefaultRelays,
	relayRuntime,
	calls
} = vi.hoisted(() => {
	function createStore<T>(initial: T) {
		let value = initial;
		const subscribers = new Set<(value: T) => void>();
		return {
			subscribe(fn: (value: T) => void) {
				fn(value);
				subscribers.add(fn);
				return () => subscribers.delete(fn);
			},
			set(next: T) {
				value = next;
				for (const fn of subscribers) {
					fn(value);
				}
			}
		};
	}

	const browserGetPublicKey = vi.fn();
	const privateGetPublicKey = vi.fn();
	const browserCapabilities: {
		nip04?: { encrypt: ReturnType<typeof vi.fn>; decrypt: ReturnType<typeof vi.fn> };
		nip44?: { encrypt: ReturnType<typeof vi.fn>; decrypt: ReturnType<typeof vi.fn> };
	} = {};
	const browserSignerInstances: object[] = [];
	const privateSignerInstances: Array<{
		secretKey: Uint8Array;
		getPublicKey: ReturnType<typeof vi.fn>;
		nip04: { encrypt: ReturnType<typeof vi.fn>; decrypt: ReturnType<typeof vi.fn> };
		nip44: { encrypt: ReturnType<typeof vi.fn>; decrypt: ReturnType<typeof vi.fn> };
	}> = [];
	const remoteSigner = {
		getPublicKey: vi.fn(),
		signEvent: vi.fn(),
		nip04: { encrypt: vi.fn(), decrypt: vi.fn() },
		nip44: { encrypt: vi.fn(), decrypt: vi.fn() },
		dispose: vi.fn().mockResolvedValue(undefined)
	};
	const loadedEvents = {
		replaceableEvents: new Map(),
		parameterizedReplaceableEvents: new Map()
	};

	return {
		loadFolloweesOfFollowees: vi.fn(),
		notificationVisibility: createStore<NotificationVisibility>('all'),
		prepareAccountInitialization: vi.fn(),
		applyAccountInitialization: vi.fn(),
		loadedEvents,
		fetchEvents: vi.fn(),
		fetchRelays: vi.fn().mockResolvedValue(undefined),
		loadFolloweesMetadataCache: vi.fn().mockResolvedValue(undefined),
		restoreRemoteSigner: vi.fn(),
		stopRemoteSigner: vi.fn(),
		clearRemoteSignerSettings: vi.fn(),
		storageClear: vi.fn(),
		storageGet: vi.fn().mockReturnValue(null),
		establishBunkerConnection: vi.fn().mockResolvedValue(remoteSigner),
		browserGetPublicKey,
		privateGetPublicKey,
		browserCapabilities,
		browserSignerInstances,
		privateSignerInstances,
		remoteSigner,
		waitNostr: vi.fn().mockResolvedValue({}),
		setDefaultRelays: vi.fn(),
		relayRuntime: { relays: [] as Array<{ url: string; read: boolean; write: boolean }> },
		calls: [] as string[]
	};
});

vi.mock('./features/notifications/application/followees-of-followees', () => ({
	loadFolloweesOfFollowees
}));

vi.mock('./features/account/application/account-signer', () => ({
	createAccountSigner: (signer: unknown) => signer
}));

vi.mock('./features/account/application/initialize-account', () => ({
	prepareAccountInitialization
}));

vi.mock('./features/account/application/apply-account-initialization', () => ({
	applyAccountInitialization
}));

vi.mock('./preferences/NotificationVisibility.svelte', () => ({
	notificationVisibility
}));

vi.mock('./Author', () => ({
	Author: class {
		fetchRelays = fetchRelays;
		fetchEvents = fetchEvents;
	}
}));

vi.mock('./WebStorage', () => ({
	WebStorage: class {
		set = vi.fn();
		get = storageGet;
		clear = storageClear;
	}
}));

vi.mock('./nip46-connection', () => ({
	establishBunkerConnection
}));

vi.mock('./nostr/signing/browser-signer', () => ({
	BrowserSigner: class {
		constructor() {
			browserSignerInstances.push(this);
		}

		getPublicKey = browserGetPublicKey;
		signEvent = vi.fn();

		get nip04() {
			return browserCapabilities.nip04;
		}

		get nip44() {
			return browserCapabilities.nip44;
		}
	}
}));

vi.mock('./nostr/signing/private-key-signer', () => ({
	PrivateKeySigner: class {
		getPublicKey = privateGetPublicKey;
		signEvent = vi.fn();
		nip04 = { encrypt: vi.fn(), decrypt: vi.fn() };
		nip44 = { encrypt: vi.fn(), decrypt: vi.fn() };

		constructor(public readonly secretKey: Uint8Array) {
			privateSignerInstances.push(this);
		}
	}
}));

vi.mock('nip07-awaiter', () => ({ waitNostr }));

vi.mock('./timelines/MainTimeline', () => ({
	rxNostr: {
		getDefaultRelays: vi.fn().mockReturnValue({}),
		setDefaultRelays,
		send: vi.fn(),
		use: vi.fn()
	}
}));

vi.mock('./cache/Events', () => ({
	loadFolloweesMetadataCache,
	pruneFolloweeReplaceableEventsCache: vi.fn()
}));

vi.mock('./features/remote-signer/application/remote-signer-runtime.svelte', () => ({
	remoteSigner: { restore: restoreRemoteSigner, stop: stopRemoteSigner }
}));

vi.mock('./features/remote-signer/application/remote-signer-settings', () => ({
	clearRemoteSignerSettings
}));

vi.mock('./stores/LoginStatus', () => ({
	setLoginStatus: vi.fn(),
	clearLoginStatus: vi.fn()
}));

const me = 'f'.repeat(64);
const followee = 'a'.repeat(64);

vi.stubGlobal('localStorage', {
	getItem: vi.fn().mockReturnValue(null),
	setItem: vi.fn(),
	removeItem: vi.fn(),
	clear: vi.fn()
});

beforeEach(async () => {
	const { auth } = await import('./auth.svelte');
	auth.reset();
	browserSignerInstances.length = 0;
	privateSignerInstances.length = 0;
	delete browserCapabilities.nip04;
	delete browserCapabilities.nip44;
	browserGetPublicKey.mockResolvedValue(me);
	privateGetPublicKey.mockResolvedValue(me);
	remoteSigner.getPublicKey.mockResolvedValue(me);
	remoteSigner.dispose.mockResolvedValue(undefined);
	storageGet.mockReturnValue(null);
	fetchEvents.mockResolvedValue(loadedEvents);
	prepareAccountInitialization.mockImplementation(async () => {
		await fetchRelays();
		await fetchEvents();
		await loadFolloweesMetadataCache([followee, me]);
		return {
			followingPubkeys: [followee],
			accountState: {},
			muteState: { mute: { type: 'unchanged' }, mutedPubkeysByKind: new Map() }
		};
	});
	applyAccountInitialization.mockReset();
	applyAccountInitialization.mockImplementation(() => calls.push('apply'));
});

describe('Login.withNpub', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		vi.restoreAllMocks();
		calls.length = 0;
		notificationVisibility.set('all');

		const { auth } = await import('./auth.svelte');
		auth.reset();

		const originalEstablish = Object.getPrototypeOf(auth).establish.bind(auth);
		const originalBeginInitialization =
			Object.getPrototypeOf(auth).beginInitialization.bind(auth);
		vi.spyOn(auth, 'beginInitialization').mockImplementation(() => {
			calls.push('begin');
			originalBeginInitialization();
		});
		vi.spyOn(auth, 'establish').mockImplementation((session) => {
			calls.push('establish');
			originalEstablish(session);
		});

		loadFolloweesMetadataCache.mockResolvedValue(undefined);
		loadFolloweesOfFollowees.mockImplementation(() => {
			calls.push('loadFolloweesOfFollowees');
		});
	});

	it('does not start the loader while notificationVisibility is not follows_of_follows', async () => {
		const { nip19 } = await import('nostr-tools');
		const { Login } = await import('./Login');
		const npub = nip19.npubEncode(me);

		const login = new Login();
		await login.withNpub(npub);

		expect(loadFolloweesOfFollowees).not.toHaveBeenCalled();
	});

	it('starts the loader with the established followees once authenticated', async () => {
		notificationVisibility.set('follows_of_follows');

		const { nip19 } = await import('nostr-tools');
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');
		const npub = nip19.npubEncode(me);

		const login = new Login();
		await login.withNpub(npub);

		expect(loadFolloweesOfFollowees).toHaveBeenCalledTimes(1);
		expect(loadFolloweesOfFollowees).toHaveBeenCalledWith(auth.followees);
		expect(auth.followees).toContain(followee);
	});

	it('starts the loader only after auth.establish()', async () => {
		notificationVisibility.set('follows_of_follows');

		const { nip19 } = await import('nostr-tools');
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');
		const npub = nip19.npubEncode(me);
		applyAccountInitialization.mockImplementation(() => {
			expect(auth.status).toBe('initializing');
			calls.push('apply');
		});

		const login = new Login();
		await login.withNpub(npub);

		expect(calls).toEqual(['begin', 'apply', 'establish', 'loadFolloweesOfFollowees']);
	});

	it('does not publish pubkey/followingPubkeys/followees/authenticated status to global auth until account initialization completes', async () => {
		let resolveMetadataCache: () => void = () => {};
		loadFolloweesMetadataCache.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					resolveMetadataCache = resolve;
				})
		);

		const { nip19 } = await import('nostr-tools');
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');
		const npub = nip19.npubEncode(me);

		const login = new Login();
		const loginPromise = login.withNpub(npub);

		await vi.waitFor(() => expect(loadFolloweesMetadataCache).toHaveBeenCalledOnce());

		expect(applyAccountInitialization).not.toHaveBeenCalled();
		expect(auth.pubkey).toBeUndefined();
		expect(auth.followingPubkeys).toEqual([]);
		expect(auth.followees).toEqual([]);
		expect(auth.status).not.toBe('authenticated');
		expect(auth.signer).toBeUndefined();
		expect(auth.loginMethod).toBeUndefined();

		resolveMetadataCache();
		await loginPromise;

		expect(auth.pubkey).toBe(me);
		expect(auth.followingPubkeys).toEqual([followee]);
		expect(auth.followees).toEqual([followee, me]);
		expect(auth.status).toBe('authenticated');
		expect(auth.signer).toBeUndefined();
		expect(auth.loginMethod).toBe('npub');
		expect(applyAccountInitialization).toHaveBeenCalledOnce();
	});

	it('does not commit or establish a new session when preparation fails', async () => {
		const { nip19 } = await import('nostr-tools');
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');
		prepareAccountInitialization.mockRejectedValueOnce(new Error('mute decrypt failed'));

		await expect(new Login().withNpub(nip19.npubEncode(me))).rejects.toThrow(
			'mute decrypt failed'
		);

		expect(applyAccountInitialization).not.toHaveBeenCalled();
		expect(auth.status).toBe('anonymous');
		expect(auth.pubkey).toBeUndefined();
	});

	it('does not establish a session when required metadata initialization fails', async () => {
		const { nip19 } = await import('nostr-tools');
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');
		loadFolloweesMetadataCache.mockRejectedValueOnce(new Error('metadata cache failed'));

		await expect(new Login().withNpub(nip19.npubEncode(me))).rejects.toThrow(
			'metadata cache failed'
		);

		expect(applyAccountInitialization).not.toHaveBeenCalled();
		expect(auth.status).toBe('anonymous');
		expect(auth.pubkey).toBeUndefined();
	});

	it('restores account settings after a read-only login', async () => {
		const { nip19 } = await import('nostr-tools');
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');
		const npub = nip19.npubEncode(me);

		const login = new Login();
		await login.withNpub(npub);

		expect(auth.status).toBe('authenticated');
		expect(restoreRemoteSigner).toHaveBeenCalledOnce();
	});

	it('does not establish a session for an invalid npub', async () => {
		const { nip19 } = await import('nostr-tools');
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');
		await new Login().withNpub(nip19.nsecEncode(new Uint8Array(32).fill(1)));
		expect(auth.loginMethod).toBeUndefined();
	});

	it('does not provide a private-list decrypter during initialization', async () => {
		const { nip19 } = await import('nostr-tools');
		const { Login } = await import('./Login');

		await new Login().withNpub(nip19.npubEncode(me));

		expect(fetchEvents).toHaveBeenCalledWith();
		expect(prepareAccountInitialization).toHaveBeenCalledWith(me, undefined);
		expect(browserSignerInstances).toHaveLength(0);
		expect(privateSignerInstances).toHaveLength(0);
		expect(establishBunkerConnection).not.toHaveBeenCalled();
	});
});

describe('Login.withNip07', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		vi.restoreAllMocks();
		notificationVisibility.set('all');
		const { auth } = await import('./auth.svelte');
		auth.reset();
	});

	it('does not establish a session when the extension rejects the public key request', async () => {
		browserGetPublicKey.mockRejectedValueOnce(new Error('extension rejected'));
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');
		await new Login().withNip07();
		expect(auth.loginMethod).toBeUndefined();
	});

	it('initializes without a decrypter when the extension has no encryption capability', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');

		await new Login().withNip07();

		expect(auth.status).toBe('authenticated');
		expect(fetchEvents).toHaveBeenCalledWith();
		expect(prepareAccountInitialization).toHaveBeenCalledWith(me, undefined);
		expect(browserSignerInstances).toHaveLength(1);
		expect(auth.signer).toBe(browserSignerInstances[0]);
		expect(restoreRemoteSigner).toHaveBeenCalledExactlyOnceWith(browserSignerInstances[0]);
		expect(warn).not.toHaveBeenCalled();
	});

	it('uses an extension NIP-44 capability for current private lists', async () => {
		const nip44 = {
			encrypt: vi.fn(),
			decrypt: vi.fn().mockResolvedValue(JSON.stringify([['p', 'private']]))
		};
		browserCapabilities.nip44 = nip44;
		const { Login } = await import('./Login');

		await new Login().withNip07();

		const decrypter = prepareAccountInitialization.mock.calls[0]?.[1];
		expect(decrypter).toEqual(expect.any(Function));
		await expect(decrypter(me, 'nip44-content')).resolves.toEqual([[['p', 'private']], false]);
	});

	it('uses an extension NIP-04 capability for legacy private lists', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const nip04 = {
			encrypt: vi.fn(),
			decrypt: vi.fn().mockResolvedValue(JSON.stringify([['p', 'private']]))
		};
		browserCapabilities.nip04 = nip04;
		const { Login } = await import('./Login');

		await new Login().withNip07();

		const decrypter = prepareAccountInitialization.mock.calls[0]?.[1];
		expect(decrypter).toEqual(expect.any(Function));
		await expect(decrypter(me, 'legacy?iv=value')).resolves.toEqual([[['p', 'private']], true]);
		await expect(decrypter(me, 'nip44-content')).resolves.toEqual([[], false]);
		expect(nip04.decrypt).toHaveBeenCalledOnce();
		expect(warn).not.toHaveBeenCalled();
	});

	it('attaches the same browser signer only after account initialization', async () => {
		const initialized = Promise.withResolvers<void>();
		loadFolloweesMetadataCache.mockReturnValue(initialized.promise);
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');
		const originalEstablish = Object.getPrototypeOf(auth).establish.bind(auth);
		vi.spyOn(auth, 'establish').mockImplementation((session) => {
			expect(auth.pubkey).toBeUndefined();
			expect(auth.signer).toBeUndefined();
			expect(session.signer).toBe(browserSignerInstances[0]);
			originalEstablish(session);
			expect(auth.pubkey).toBe(me);
			expect(auth.signer).toBe(browserSignerInstances[0]);
		});

		const loggingIn = new Login().withNip07();
		await vi.waitFor(() => expect(browserSignerInstances).toHaveLength(1));
		expect(auth.pubkey).toBeUndefined();
		expect(auth.signer).toBeUndefined();
		expect(auth.loginMethod).toBeUndefined();

		initialized.resolve();
		await loggingIn;

		expect(auth.signer).toBe(browserSignerInstances[0]);
		expect(auth.status).toBe('authenticated');
		expect(auth.loginMethod).toBe('NIP-07');
	});
});

describe('Login.withNsec', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		vi.restoreAllMocks();
		calls.length = 0;
		notificationVisibility.set('all');

		const { auth } = await import('./auth.svelte');
		auth.reset();

		loadFolloweesMetadataCache.mockResolvedValue(undefined);
	});

	it('starts the remote signer for a signing-capable session', async () => {
		const { nip19 } = await import('nostr-tools');
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');

		const seckey = new Uint8Array(32).fill(1);
		const nsec = nip19.nsecEncode(seckey);

		const login = new Login();
		await login.withNsec(nsec);

		expect(auth.status).toBe('authenticated');
		expect(auth.pubkey).toBe(me);
		expect(privateSignerInstances).toHaveLength(1);
		expect(privateSignerInstances[0]?.secretKey).toEqual(seckey);
		expect(auth.signer).toBe(privateSignerInstances[0]);
		expect(restoreRemoteSigner).toHaveBeenCalledTimes(1);
	});

	it('provides a private-list decrypter from both encryption capabilities', async () => {
		const { nip19 } = await import('nostr-tools');
		const { Login } = await import('./Login');

		await new Login().withNsec(nip19.nsecEncode(new Uint8Array(32).fill(1)));

		expect(prepareAccountInitialization).toHaveBeenCalledWith(me, expect.any(Function));
		expect(privateSignerInstances).toHaveLength(1);
		const { auth } = await import('./auth.svelte');
		expect(auth.signer).toBe(privateSignerInstances[0]);
	});

	it('does not publish the private-key signer before account initialization completes', async () => {
		const initialized = Promise.withResolvers<void>();
		loadFolloweesMetadataCache.mockReturnValue(initialized.promise);
		const { nip19 } = await import('nostr-tools');
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');

		const loggingIn = new Login().withNsec(nip19.nsecEncode(new Uint8Array(32).fill(1)));
		await vi.waitFor(() => expect(privateSignerInstances).toHaveLength(1));
		expect(auth.pubkey).toBeUndefined();
		expect(auth.signer).toBeUndefined();
		expect(auth.loginMethod).toBeUndefined();

		initialized.resolve();
		await loggingIn;

		expect(auth.pubkey).toBe(me);
		expect(auth.signer).toBe(privateSignerInstances[0]);
		expect(auth.loginMethod).toBe('nsec');
	});
});

describe('Login.withNip46', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		notificationVisibility.set('all');
		const { auth } = await import('./auth.svelte');
		auth.reset();
	});

	it('does not dispose a signer when connection establishment fails', async () => {
		establishBunkerConnection.mockRejectedValueOnce(new Error('connection failed'));
		const time = vi.spyOn(console, 'time').mockImplementation(() => {});
		const timeEnd = vi.spyOn(console, 'timeEnd').mockImplementation(() => {});
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');

		await expect(new Login().withNip46('bunker://remote')).resolves.toBe(false);

		expect(remoteSigner.dispose).not.toHaveBeenCalled();
		expect(auth.signer).toBeUndefined();
		expect(auth.loginMethod).toBeUndefined();
		time.mockRestore();
		timeEnd.mockRestore();
	});

	it('uses the connected remote signer for initialization and the active session', async () => {
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');

		await new Login().withNip46('bunker://remote');

		expect(establishBunkerConnection).toHaveBeenCalledWith('bunker://remote');
		expect(prepareAccountInitialization).toHaveBeenCalledWith(me, expect.any(Function));
		expect(auth.signer).toBe(remoteSigner);
		expect(restoreRemoteSigner).toHaveBeenCalledOnce();
	});

	it('does not publish the remote signer before account initialization completes', async () => {
		const initialized = Promise.withResolvers<void>();
		loadFolloweesMetadataCache.mockReturnValue(initialized.promise);
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');

		const loggingIn = new Login().withNip46('bunker://remote');
		await vi.waitFor(() => expect(establishBunkerConnection).toHaveBeenCalledOnce());
		expect(auth.pubkey).toBeUndefined();
		expect(auth.signer).toBeUndefined();
		expect(auth.loginMethod).toBeUndefined();

		initialized.resolve();
		await loggingIn;

		expect(auth.pubkey).toBe(me);
		expect(auth.signer).toBe(remoteSigner);
		expect(auth.loginMethod).toBe('NIP-46');
	});

	it('cleans up the remote connection when account initialization fails', async () => {
		fetchRelays.mockRejectedValueOnce(new Error('initialization failed'));
		const time = vi.spyOn(console, 'time').mockImplementation(() => {});
		const timeEnd = vi.spyOn(console, 'timeEnd').mockImplementation(() => {});
		const { auth } = await import('./auth.svelte');
		const { Login } = await import('./Login');

		await expect(new Login().withNip46('bunker://remote')).rejects.toThrow(
			'initialization failed'
		);

		expect(remoteSigner.dispose).toHaveBeenCalledOnce();
		expect(auth.signer).toBeUndefined();
		expect(auth.status).toBe('anonymous');
		expect(auth.loginMethod).toBeUndefined();
		time.mockRestore();
		timeEnd.mockRestore();
	});

	it('preserves the initialization error when signer disposal fails', async () => {
		fetchRelays.mockRejectedValueOnce(new Error('initialization failed'));
		remoteSigner.dispose.mockRejectedValueOnce(new Error('dispose failed'));
		const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
		const time = vi.spyOn(console, 'time').mockImplementation(() => {});
		const timeEnd = vi.spyOn(console, 'timeEnd').mockImplementation(() => {});
		const { Login } = await import('./Login');

		await expect(new Login().withNip46('bunker://remote')).rejects.toThrow(
			'initialization failed'
		);

		expect(debug).toHaveBeenCalledWith('[signer] dispose error', expect.any(Error));
		debug.mockRestore();
		time.mockRestore();
		timeEnd.mockRestore();
	});
});

describe('session teardown', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		const { auth } = await import('./auth.svelte');
		auth.reset();
		remoteSigner.dispose.mockResolvedValue(undefined);
	});

	it('stops read aloud when logging out or switching accounts', async () => {
		const cancel = vi.fn();
		const previousWindow = globalThis.window;
		vi.stubGlobal('window', {
			speechSynthesis: { cancel },
			SpeechSynthesisUtterance: class {}
		});
		const { readAloud } = await import('./features/read-aloud/application/read-aloud.svelte');
		const { auth } = await import('./auth.svelte');
		const { Login, resetLoginState } = await import('./Login');
		const { nip19 } = await import('nostr-tools');
		try {
			auth.establish({ pubkey: followee, followingPubkeys: [], loginMethod: 'npub' });
			readAloud.setEnabled(true);
			await new Login().withNpub(nip19.npubEncode(me));
			expect(readAloud.enabled).toBe(false);
			expect(cancel).toHaveBeenCalledTimes(1);

			readAloud.setEnabled(true);
			await resetLoginState();
			expect(readAloud.enabled).toBe(false);
			expect(cancel).toHaveBeenCalledTimes(2);
		} finally {
			readAloud.setEnabled(false);
			vi.stubGlobal('window', previousWindow);
		}
	});

	it('detaches the remote signer and clears session state before cleanup completes', async () => {
		const cleanup = Promise.withResolvers<void>();
		remoteSigner.dispose.mockReturnValue(cleanup.promise);
		const { auth } = await import('./auth.svelte');
		const { resetLoginState } = await import('./Login');
		auth.establish({
			pubkey: me,
			followingPubkeys: [followee],
			loginMethod: 'NIP-46',
			signer: remoteSigner
		});
		const resetting = resetLoginState();

		expect(remoteSigner.dispose).toHaveBeenCalledOnce();
		expect(stopRemoteSigner).toHaveBeenCalledBefore(remoteSigner.dispose);
		expect(auth.status).toBe('anonymous');
		expect(auth.loginMethod).toBeUndefined();
		expect(auth.signer).toBeUndefined();
		let resetCompleted = false;
		void resetting.then(() => (resetCompleted = true));
		await Promise.resolve();
		expect(resetCompleted).toBe(false);

		cleanup.resolve();
		await resetting;
	});

	it.each(['succeeds', 'fails'])('logs out after signer storage cleanup %s', async (outcome) => {
		const calls: string[] = [];
		const cleanup = Promise.withResolvers<void>();
		const deletion = Promise.withResolvers<void>();
		clearRemoteSignerSettings.mockImplementationOnce(() => {
			calls.push('clear signer settings');
			return deletion.promise;
		});
		remoteSigner.dispose.mockImplementation(() => {
			calls.push('dispose');
			return cleanup.promise;
		});
		storageClear.mockImplementation(() => calls.push('clear storage'));
		vi.stubGlobal('location', {
			set href(path: string) {
				calls.push(`navigate:${path}`);
			}
		});
		const { auth } = await import('./auth.svelte');
		const { logout } = await import('./Login');
		auth.establish({
			pubkey: me,
			followingPubkeys: [followee],
			loginMethod: 'NIP-46',
			signer: remoteSigner
		});
		const loggingOut = logout();

		expect(calls).toEqual(['dispose']);
		expect(auth.status).toBe('anonymous');
		expect(auth.loginMethod).toBeUndefined();
		cleanup.resolve();
		await vi.waitFor(() => expect(calls).toEqual(['dispose', 'clear signer settings']));
		if (outcome === 'fails') {
			deletion.reject(new Error('IndexedDB deletion failed'));
		} else {
			deletion.resolve();
		}
		await loggingOut;

		expect(calls).toEqual(['dispose', 'clear signer settings', 'clear storage', 'navigate:/']);
	});

	it('tears down a session whose signer has no disposable resource', async () => {
		const { auth } = await import('./auth.svelte');
		const { resetLoginState } = await import('./Login');
		const { pinnedNotes } =
			await import('./features/pinned-notes/application/pinned-notes-runtime.svelte');
		pinnedNotes.initialize(me);
		auth.establish({
			pubkey: me,
			followingPubkeys: [],
			loginMethod: 'NIP-07',
			signer: { getPublicKey: vi.fn(), signEvent: vi.fn() }
		});

		await expect(resetLoginState()).resolves.toBeUndefined();

		expect(auth.status).toBe('anonymous');
		expect(auth.signer).toBeUndefined();
		expect(pinnedNotes.owner).toBeUndefined();
	});

	it('clears kind mute state during account reset', async () => {
		const { resetLoginState } = await import('./Login');
		const event = {
			id: 'kind-mute',
			pubkey: me,
			kind: 30007,
			created_at: 1,
			tags: [
				['d', '6'],
				['p', 'muted']
			],
			content: '',
			sig: 'sig'
		};
		applyKindMuteInitialization(me, new Map([[6, prepareKindMuteState(event)]]));
		expect(isKindMutedPubkey(6, 'muted')).toBe(true);
		await resetLoginState();
		expect(isKindMutedPubkey(6, 'muted')).toBe(false);
	});
});

describe('tryLogin', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		vi.restoreAllMocks();
		const { auth } = await import('./auth.svelte');
		auth.reset();
	});

	it('uses persisted login only to select the login flow', async () => {
		const { auth } = await import('./auth.svelte');
		const { Login, tryLogin } = await import('./Login');
		const establishAuth = () =>
			auth.establish({ pubkey: me, followingPubkeys: [], loginMethod: 'npub' });
		const flows = {
			nip07: vi.spyOn(Login.prototype, 'withNip07').mockImplementation(async () => {
				establishAuth();
			}),
			nip46: vi.spyOn(Login.prototype, 'withNip46').mockImplementation(async () => {
				establishAuth();
				return true;
			}),
			nsec: vi.spyOn(Login.prototype, 'withNsec').mockImplementation(async () => {
				establishAuth();
			}),
			npub: vi.spyOn(Login.prototype, 'withNpub').mockImplementation(async () => {
				establishAuth();
			})
		};
		const cases = [
			['NIP-07', 'nip07'],
			['bunker://remote', 'nip46'],
			['nsec1saved', 'nsec'],
			['npub1saved', 'npub']
		] as const;

		for (const [savedLogin, selectedFlow] of cases) {
			auth.reset();
			storageGet.mockReturnValue(savedLogin);
			for (const flow of Object.values(flows)) {
				flow.mockClear();
			}

			await expect(tryLogin()).resolves.toBe(true);

			for (const [name, flow] of Object.entries(flows)) {
				expect(flow).toHaveBeenCalledTimes(name === selectedFlow ? 1 : 0);
			}
		}
	});

	it.each(['missing', 'unusable'] as const)(
		'starts a retry from localized application relays when account relay data is %s',
		async (relayData) => {
			const { nip19 } = await import('nostr-tools');
			const { locale } = await import('svelte-i18n');
			const { defaultRelays, localizedRelays } = await import('./Constants');
			const { RelayList } = await import('./author/RelayList');
			const { auth } = await import('./auth.svelte');
			const { tryLogin } = await import('./Login');
			const { prepareAccountInitialization: actualPrepare } = await vi.importActual<
				typeof import('./features/account/application/initialize-account')
			>('./features/account/application/initialize-account');
			const b = 'b'.repeat(64);
			const c = 'c'.repeat(64);
			const bRelays = [{ url: 'wss://account-b.example', read: true, write: false }];
			const applicationDefaults = [...defaultRelays, ...localizedRelays.ja];
			const event = (kind: number, tags: string[][] = [], content = '') => ({
				id: '',
				pubkey: '',
				created_at: 0,
				kind,
				tags,
				content,
				sig: ''
			});
			const relaysSeenByEventFetch: (typeof applicationDefaults)[] = [];

			locale.set('ja');
			setDefaultRelays.mockImplementation((relays) => {
				relayRuntime.relays = relays;
			});
			prepareAccountInitialization.mockImplementation(actualPrepare);
			storageGet
				.mockReturnValueOnce(nip19.npubEncode(b))
				.mockReturnValueOnce(nip19.npubEncode(c));
			fetchRelays
				.mockImplementationOnce(async () => {
					RelayList.apply(
						new Map([[10002, event(10002, [['r', bRelays[0].url, 'read']])]])
					);
				})
				.mockImplementationOnce(async () => {
					RelayList.apply(
						new Map(
							relayData === 'missing'
								? []
								: [
										[10002, event(10002, [['r', 'not-a-relay-url']])],
										[
											3,
											event(
												3,
												[],
												JSON.stringify({
													'not-a-relay-url': { read: true, write: true }
												})
											)
										]
									]
						)
					);
				});
			fetchEvents.mockImplementation(async () => {
				relaysSeenByEventFetch.push([...relayRuntime.relays]);
				if (relaysSeenByEventFetch.length === 1) {
					throw new Error('account B initialization failed');
				}
				return { replaceableEvents: new Map(), parameterizedReplaceableEvents: new Map() };
			});

			try {
				await expect(tryLogin()).resolves.toBe(false);
				expect(auth.status).toBe('anonymous');
				expect(relayRuntime.relays).toEqual(applicationDefaults);
				expect(relayRuntime.relays.map(({ url }) => url)).not.toContain(bRelays[0].url);
				await expect(tryLogin()).resolves.toBe(true);
				expect(relaysSeenByEventFetch).toEqual([bRelays, applicationDefaults]);
				expect(auth.pubkey).toBe(c);
			} finally {
				locale.set('en');
			}
		}
	);
});

vi.mock('$lib/nostr/relay/read-exclusion', () => ({
	clearReadExclusions: vi.fn()
}));
