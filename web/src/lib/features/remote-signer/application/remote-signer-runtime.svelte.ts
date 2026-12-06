import type { ClientSession, RemoteSigner, Signer } from '@nostter/remote-signer';
import { liveQuery } from 'dexie';
import { generateSecretKey } from 'nostr-tools/pure';
import { bytesToHex, hexToBytes } from 'nostr-tools/utils';
import { browser } from '$app/environment';
import { appName } from '$lib/app';
import { auth } from '$lib/auth.svelte';
import { PrivateKeySigner } from '$lib/nostr/signing/private-key-signer';
import type { Signer as AccountSigner } from '$lib/nostr/signing/signer';
import { remoteSignerDb, type RemoteSignerSettings } from './remote-signer-settings';

type Account = {
	pubkey: string;
	signer: AccountSigner | undefined;
	unsubscribe?: () => void;
};

type Run = {
	controller: AbortController;
	secretKey?: string;
	server?: RemoteSigner;
	saving?: Promise<void>;
};

const { accounts } = remoteSignerDb;
const rejectedKeys = new Map<string, string>();
let enabled = $state(false);
let status = $state<'idle' | 'waiting' | 'starting' | 'running' | 'error'>('idle');
let account: Account | undefined;
let run: Run | undefined;

function isCurrent(owner: Account): boolean {
	return account === owner && auth.pubkey === owner.pubkey && auth.signer === owner.signer;
}

function stopRun(): Promise<void> | undefined {
	const previous = run;
	run = undefined;
	try {
		previous?.server?.dispose();
	} finally {
		previous?.controller.abort();
	}
	return previous?.saving;
}

function fail(): void {
	stopRun();
	status = 'error';
}

function applySettings(owner: Account, settings: RemoteSignerSettings | undefined): void {
	if (!isCurrent(owner)) {
		return;
	}

	enabled = settings !== undefined;
	const rejectedKey = rejectedKeys.get(owner.pubkey);
	if (rejectedKey && rejectedKey === settings?.secretKey) {
		fail();
		return;
	}
	rejectedKeys.delete(owner.pubkey);

	const { signer } = owner;
	const nip44 = signer?.nip44;
	if (!settings || !signer || !nip44) {
		stopRun();
		if (status !== 'error') {
			status = 'idle';
		}
		return;
	}
	if (run?.secretKey !== undefined && run.secretKey !== settings.secretKey) {
		stopRun();
	}
	if (!run && status !== 'error') {
		void requestLock(owner, {
			getPublicKey: () => signer.getPublicKey(),
			signEvent: (event) => signer.signEvent(event),
			nip04: signer.nip04,
			nip44
		});
	}
}

function observe(owner: Account): void {
	owner.unsubscribe?.();
	const subscription = liveQuery(() => accounts.get(owner.pubkey)).subscribe({
		next: (settings) => applySettings(owner, settings),
		error: () => {
			if (isCurrent(owner)) {
				fail();
			}
		}
	});
	owner.unsubscribe = () => subscription.unsubscribe();
}

async function saveSessions(
	owner: Account,
	attempt: Run,
	secretKey: string,
	sessions: ClientSession[]
): Promise<void> {
	if (rejectedKeys.get(owner.pubkey) === secretKey) {
		return;
	}
	try {
		await remoteSignerDb.transaction('rw', accounts, async () => {
			const saved = await accounts.get(owner.pubkey);
			if (saved?.secretKey === secretKey) {
				await accounts.update(owner.pubkey, { sessions });
			}
		});
	} catch {
		rejectedKeys.set(owner.pubkey, secretKey);
		if (run === attempt && isCurrent(owner)) {
			fail();
		}
		try {
			// Discard stale authorization before a waiting tab can take over.
			await remoteSignerDb.transaction('rw', accounts, async () => {
				const saved = await accounts.get(owner.pubkey);
				if (saved?.secretKey === secretKey) {
					await accounts.delete(owner.pubkey);
				}
			});
		} catch {
			// If the database cannot be changed, the rejected key can only be blocked in this tab.
		}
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
			`${appName}:remote-signer:${owner.pubkey}`,
			{ signal },
			async () => {
				if (!active()) {
					return;
				}

				const stopped = new Promise<void>((resolve) =>
					signal.addEventListener('abort', () => resolve(), { once: true })
				);

				async function start() {
					if (!browser) {
						return;
					}
					const settings = await accounts.get(owner.pubkey);
					if (!active()) {
						return;
					}
					applySettings(owner, settings);
					if (!settings || !active()) {
						return;
					}
					const { secretKey } = settings;
					attempt.secretKey = secretKey;
					status = 'starting';

					await import('$lib/platform/browser/remote-signer-polyfills');
					if (!active()) {
						return;
					}
					const { RemoteSigner } = await import('@nostter/remote-signer');
					if (!active()) {
						return;
					}
					const current = await accounts.get(owner.pubkey);
					if (!active()) {
						return;
					}
					if (current?.secretKey !== secretKey) {
						applySettings(owner, current);
						return;
					}

					const server = new RemoteSigner({
						signer,
						communicationSigner: new PrivateKeySigner(hexToBytes(secretKey)),
						relays: ['wss://ephemeral.snowflare.cc/'],
						sessions: current.sessions,
						onSessionsChange(sessions) {
							if (active()) {
								// The library reports detached snapshots synchronously and does not await persistence.
								attempt.saving = (attempt.saving ?? Promise.resolve()).then(() =>
									saveSessions(owner, attempt, secretKey, sessions)
								);
							}
						},
						onError() {
							if (active()) {
								try {
									server.getSessions();
								} catch {
									fail();
								}
							}
						}
					});
					attempt.server = server;
					await server.start();
					if (active()) {
						status = 'running';
					}
				}

				// Dispose promptly on stop, then drain accepted snapshots before releasing the lock.
				try {
					await Promise.race([start(), stopped]);
					await stopped;
				} catch {
					if (active()) {
						fail();
					}
				} finally {
					await attempt.saving;
				}
			}
		);
	} catch {
		if (active()) {
			fail();
		}
	}
}

function stop(): Promise<void> | undefined {
	const previous = account;
	account = undefined;
	previous?.unsubscribe?.();
	const saving = stopRun();
	enabled = false;
	status = 'idle';
	return saving;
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
		if (pubkey) {
			const owner = { pubkey, signer };
			account = owner;
			observe(owner);
		}
	},
	async enable(): Promise<void> {
		const owner = account;
		if (!owner?.signer?.nip44) {
			return;
		}
		try {
			await remoteSignerDb.transaction('rw', accounts, async () => {
				const saved = await accounts.get(owner.pubkey);
				if (!saved && isCurrent(owner)) {
					await accounts.add({
						pubkey: owner.pubkey,
						secretKey: bytesToHex(generateSecretKey()),
						sessions: []
					});
				}
			});
			if (isCurrent(owner) && status === 'error') {
				this.retry();
			}
		} catch {
			if (isCurrent(owner)) {
				fail();
			}
		}
	},
	async disable(): Promise<void> {
		const owner = account;
		if (!owner || !isCurrent(owner)) {
			return;
		}
		try {
			await remoteSignerDb.transaction('rw', accounts, async () => {
				if (isCurrent(owner)) {
					await accounts.delete(owner.pubkey);
				}
			});
		} catch {
			if (isCurrent(owner)) {
				fail();
			}
		}
	},
	retry(): void {
		if (account) {
			status = 'idle';
			observe(account);
		}
	},
	createBunkerUrl(): string | undefined {
		if (account && isCurrent(account) && status === 'running') {
			return run?.server?.createBunkerUrl();
		}
	}
};
