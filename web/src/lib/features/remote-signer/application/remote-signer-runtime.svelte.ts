import type { ClientSession, RemoteSigner, Signer } from '@nostter/remote-signer';
import { generateSecretKey } from 'nostr-tools/pure';
import { bytesToHex, hexToBytes } from 'nostr-tools/utils';
import { browser } from '$app/environment';
import { appName } from '$lib/app';
import { auth } from '$lib/auth.svelte';
import { PrivateKeySigner } from '$lib/nostr/signing/private-key-signer';
import type { Signer as AccountSigner } from '$lib/nostr/signing/signer';
import { persistedStore } from '$lib/platform/storage/persisted-store';

export const remoteSignerStoragePrefix = `${appName}:remote-signer:`;

type Settings =
	| { enabled: false; sessions: [] }
	| {
			enabled: true;
			secretKey: string;
			sessions: ClientSession[];
	  };

type Account = {
	pubkey: string;
	signer: AccountSigner | undefined;
	store: ReturnType<typeof persistedStore<Settings>>;
	unsubscribe?: () => void;
};

type Run = {
	controller: AbortController;
	secretKey?: string;
	server?: RemoteSigner;
};

const disabled: Settings = { enabled: false, sessions: [] };
let enabled = $state(false);
let status = $state<'idle' | 'waiting' | 'starting' | 'running' | 'error'>('idle');
let account: Account | undefined;
let run: Run | undefined;

function isCurrent(owner: Account): boolean {
	return account === owner && auth.pubkey === owner.pubkey && auth.signer === owner.signer;
}

function readSettings(owner: Account): Settings {
	// A cached store can miss changes while this account is inactive or when storage is cleared.
	const raw = localStorage.getItem(remoteSignerStoragePrefix + owner.pubkey);
	return raw === null ? disabled : (JSON.parse(raw) as Settings);
}

function stopRun(): void {
	const previous = run;
	run = undefined;
	try {
		previous?.server?.dispose();
	} finally {
		previous?.controller.abort();
	}
}

function fail(): void {
	stopRun();
	status = 'error';
}

function refresh(owner: Account, retry = false): void {
	if (!isCurrent(owner)) {
		return;
	}
	try {
		const settings = readSettings(owner);
		enabled = settings.enabled === true;
		const nip44 = owner.signer?.nip44;
		if (!settings.enabled || !owner.signer || !nip44) {
			stopRun();
			status = 'idle';
			return;
		}
		if (run?.secretKey !== undefined && run.secretKey !== settings.secretKey) {
			stopRun();
		}
		if (!run && (status !== 'error' || retry)) {
			const signer = owner.signer;
			void requestLock(owner, {
				getPublicKey: () => signer.getPublicKey(),
				signEvent: (event) => signer.signEvent(event),
				nip04: signer.nip04,
				nip44
			});
		}
	} catch {
		fail();
	}
}

async function requestLock(owner: Account, signer: Signer): Promise<void> {
	const attempt: Run = { controller: new AbortController() };
	run = attempt;
	status = 'waiting';
	const { signal } = attempt.controller;
	const active = () => run === attempt && isCurrent(owner);

	try {
		await navigator.locks.request(
			remoteSignerStoragePrefix + owner.pubkey,
			{ signal },
			async () => {
				if (!active()) {
					return;
				}
				const settings = readSettings(owner);
				if (!settings.enabled) {
					refresh(owner);
					return;
				}
				const { secretKey } = settings;
				attempt.secretKey = secretKey;
				status = 'starting';

				const stopped = new Promise<void>((resolve) =>
					signal.addEventListener('abort', () => resolve(), { once: true })
				);

				async function start() {
					if (!browser) {
						return;
					}
					await import('$lib/platform/browser/remote-signer-polyfills');
					if (!active()) {
						return;
					}
					const { RemoteSigner } = await import('@nostter/remote-signer');
					if (!active()) {
						return;
					}
					const current = readSettings(owner);
					if (!current.enabled || current.secretKey !== secretKey) {
						refresh(owner);
						return;
					}

					const server = new RemoteSigner({
						signer,
						communicationSigner: new PrivateKeySigner(hexToBytes(current.secretKey)),
						relays: ['wss://ephemeral.snowflare.cc/'],
						sessions: current.sessions,
						onSessionsChange(sessions) {
							if (!active()) {
								return;
							}
							const saved = readSettings(owner);
							if (!saved.enabled || saved.secretKey !== current.secretKey) {
								refresh(owner);
								return;
							}
							// update writes to storage before notifying subscribers, which read it again.
							owner.store.update(() => ({ ...saved, sessions }));
						},
						onError() {
							if (!active()) {
								return;
							}
							try {
								server.getSessions();
							} catch {
								fail();
							}
						}
					});
					attempt.server = server;
					await server.start();
					if (active()) {
						refresh(owner);
						if (active()) {
							status = 'running';
						}
					}
				}

				// Disposal and lock release must not wait for an import or startup promise.
				try {
					await Promise.race([start(), stopped]);
					await stopped;
				} catch {
					if (active()) {
						fail();
					}
				}
			}
		);
	} catch {
		if (active()) {
			fail();
		}
	}
}

function stop(): void {
	const previous = account;
	account = undefined;
	previous?.unsubscribe?.();
	stopRun();
	enabled = false;
	status = 'idle';
}

export const remoteSigner = {
	get enabled() {
		return enabled;
	},
	get status() {
		return status;
	},
	stop,
	restore(): void {
		stop();
		const { pubkey, signer } = auth;
		if (!pubkey) {
			return;
		}
		try {
			localStorage.removeItem(remoteSignerStoragePrefix + 'secret');
			localStorage.removeItem(remoteSignerStoragePrefix + 'client-pubkey');
			const store = persistedStore<Settings>(`remote-signer:${pubkey}`, disabled, {
				onParseError: () => {},
				onWriteError: () => {
					throw new Error('Unable to save remote signer settings');
				}
			});
			const owner: Account = { pubkey, signer, store };
			account = owner;
			const unsubscribe = store.subscribe(() => refresh(owner));
			const onStorage = (event: StorageEvent) => {
				if (
					event.storageArea === localStorage &&
					(event.key === null ||
						(event.key === remoteSignerStoragePrefix + pubkey &&
							event.newValue === null))
				) {
					refresh(owner);
				}
			};
			window.addEventListener('storage', onStorage);
			owner.unsubscribe = () => {
				unsubscribe();
				window.removeEventListener('storage', onStorage);
			};
		} catch {
			fail();
		}
	},
	enable(): void {
		const owner = account;
		if (!owner || !isCurrent(owner) || !owner.signer?.nip44) {
			return;
		}
		try {
			if (!readSettings(owner).enabled) {
				owner.store.update(() => ({
					enabled: true,
					secretKey: bytesToHex(generateSecretKey()),
					sessions: []
				}));
			}
			refresh(owner, true);
		} catch {
			fail();
		}
	},
	disable(): void {
		const owner = account;
		if (!owner || !isCurrent(owner)) {
			return;
		}
		try {
			stopRun();
			owner.store.update(() => disabled);
		} catch {
			fail();
		}
	},
	retry(): void {
		if (account) {
			refresh(account, true);
		} else {
			this.restore();
		}
	},
	createBunkerUrl(): string | undefined {
		const owner = account;
		const attempt = run;
		if (!owner || !attempt?.server || status !== 'running') {
			return;
		}
		refresh(owner);
		if (run === attempt && isCurrent(owner)) {
			return attempt.server.createBunkerUrl();
		}
	}
};
