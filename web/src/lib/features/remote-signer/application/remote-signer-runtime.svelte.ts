import type { ClientSession, RemoteSigner, Signer } from '@nostter/remote-signer';
import { liveQuery } from 'dexie';
import { generateSecretKey } from 'nostr-tools/pure';
import { bytesToHex, hexToBytes } from 'nostr-tools/utils';
import { browser } from '$app/environment';
import { appName } from '$lib/app';
import { auth } from '$lib/auth.svelte';
import { PrivateKeySigner } from '$lib/nostr/signing/private-key-signer';
import type { Signer as AccountSigner } from '$lib/nostr/signing/signer';
import {
	remoteSignerDb,
	removeLegacyRemoteSignerSettings,
	type RemoteSignerSettings
} from './remote-signer-settings';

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
let enabled = $state(false);
let clientSessions = $state.raw<readonly ClientSession[]>([]);
let labels = $state.raw<Record<string, string>>({});
let status = $state<'idle' | 'waiting' | 'starting' | 'running' | 'error'>('idle');
let account: Account | undefined;
let run: Run | undefined;

function isCurrent(owner: Account): boolean {
	return account === owner;
}

function stopRun(): Promise<void> | undefined {
	const previous = run;
	run = undefined;
	clientSessions = [];
	labels = {};
	try {
		if (previous?.server) {
			console.debug('[remote signer] Stopping server');
			previous.server.dispose();
		}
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
			console.error('[remote signer] Failed to observe settings');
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
	const credentials = accounts
		.where('pubkey')
		.equals(owner.pubkey)
		.filter((saved) => saved.secretKey === secretKey);
	try {
		let savedLabels: Record<string, string> | undefined;
		await credentials.modify((saved) => {
			saved.sessions = sessions;
			if (saved.labels) {
				const authorized = new Set(sessions.map(({ pubkey }) => pubkey));
				savedLabels = Object.fromEntries(
					Object.entries(saved.labels).filter(([pubkey]) => authorized.has(pubkey))
				);
				saved.labels = savedLabels;
			}
		});
		if (run === attempt && savedLabels) {
			labels = savedLabels;
		}
	} catch {
		console.error('[remote signer] Failed to save sessions');
		if (run === attempt) {
			fail();
		}
		try {
			await credentials.delete();
		} catch {
			console.error('[remote signer] Failed to delete settings after session save failure');
		}
	}
}

async function requestLock(owner: Account, signer: Signer): Promise<void> {
	const attempt: Run = { controller: new AbortController() };
	run = attempt;
	status = 'waiting';
	console.debug('[remote signer] Waiting for server lock');
	const { signal } = attempt.controller;
	const active = () => run === attempt;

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
					status = 'starting';
					console.debug('[remote signer] Starting server');

					await import('$lib/platform/browser/remote-signer-polyfills');
					if (!active()) {
						return;
					}
					const { RemoteSigner } = await import('@nostter/remote-signer');
					let settings: RemoteSignerSettings | undefined;
					try {
						settings = await accounts.get(owner.pubkey);
					} catch {
						console.error('[remote signer] Failed to read settings');
						if (active()) {
							fail();
						}
						return;
					}
					if (!active()) {
						return;
					}
					applySettings(owner, settings);
					if (!settings || !active()) {
						return;
					}
					const { secretKey, sessions } = settings;
					attempt.secretKey = secretKey;

					const server = new RemoteSigner({
						signer,
						communicationSigner: new PrivateKeySigner(hexToBytes(secretKey)),
						relays: ['wss://ephemeral.snowflare.cc/'],
						sessions,
						onSessionsChange(sessions) {
							if (active()) {
								clientSessions = sessions;
								// The library reports detached snapshots synchronously and does not await persistence.
								attempt.saving = (attempt.saving ?? Promise.resolve()).then(() =>
									saveSessions(owner, attempt, secretKey, sessions)
								);
							}
						},
						onRequestReceived(eventId, clientPubkey, method) {
							console.debug('[remote signer] Request received', {
								eventId,
								clientPubkey,
								method
							});
						},
						onResponseAccepted(eventId, clientPubkey, requestEventId) {
							console.debug('[remote signer] Response accepted by relay', {
								eventId,
								clientPubkey,
								requestEventId
							});
						},
						onError(error) {
							console.error('[remote signer] Server error:', error.message);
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
						clientSessions = server.getSessions();
						labels = settings.labels ?? {};
						status = 'running';
						console.debug('[remote signer] Server started');
					}
				}

				// Dispose promptly on stop, then drain accepted snapshots before releasing the lock.
				try {
					await Promise.race([start(), stopped]);
					await stopped;
				} catch {
					if (active()) {
						console.error('[remote signer] Failed to start server');
						fail();
					}
				} finally {
					await attempt.saving;
				}
			}
		);
	} catch {
		if (active()) {
			console.error('[remote signer] Failed to acquire server lock');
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
	get sessions() {
		return clientSessions;
	},
	getLabel(pubkey: string): string | undefined {
		return labels[pubkey];
	},
	async setLabel(pubkey: string, value: string): Promise<void> {
		const owner = account;
		const attempt = run;
		if (
			!owner ||
			!attempt?.secretKey ||
			status !== 'running' ||
			!clientSessions.some((session) => session.pubkey === pubkey)
		) {
			throw new Error('Client is no longer available');
		}
		const { secretKey } = attempt;
		const label = value.trim();
		const saving = (attempt.saving ?? Promise.resolve()).then(async () => {
			let savedLabels: Record<string, string> = {};
			const updated = await accounts
				.where('pubkey')
				.equals(owner.pubkey)
				.filter(
					(saved) =>
						saved.secretKey === secretKey &&
						saved.sessions.some((session) => session.pubkey === pubkey)
				)
				.modify((saved) => {
					savedLabels = { ...saved.labels };
					if (label) {
						savedLabels[pubkey] = label;
					} else {
						delete savedLabels[pubkey];
					}
					saved.labels = savedLabels;
				});
			if (!updated) {
				throw new Error('Client is no longer available');
			}
			if (run === attempt) {
				labels = savedLabels;
			}
		});
		attempt.saving = saving.catch(() => {});
		await saving;
	},
	revoke(pubkey: string): void {
		if (status === 'running') {
			run?.server?.revoke(pubkey);
		}
	},
	get enabled() {
		return enabled;
	},
	get status() {
		return status;
	},
	stop,
	restore(signer: AccountSigner | undefined): void {
		const { pubkey } = auth;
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
			removeLegacyRemoteSignerSettings();
			if (isCurrent(owner) && status === 'error') {
				this.retry();
			}
		} catch {
			console.error('[remote signer] Failed to save settings');
			if (isCurrent(owner)) {
				fail();
			}
		}
	},
	async disable(): Promise<void> {
		const owner = account;
		if (!owner) {
			return;
		}
		try {
			await remoteSignerDb.transaction('rw', accounts, async () => {
				if (isCurrent(owner)) {
					await accounts.delete(owner.pubkey);
				}
			});
		} catch {
			console.error('[remote signer] Failed to delete settings');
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
	async connect(url: string): Promise<void> {
		const server = run?.server;
		if (status !== 'running' || !server) {
			throw new Error('The remote signer is not running.');
		}
		await server.connect(url);
	},
	createBunkerUrl(): string | undefined {
		if (status === 'running') {
			return run?.server?.createBunkerUrl();
		}
	}
};
