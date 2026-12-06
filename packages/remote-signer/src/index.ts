import { parseNip46ClientMetadata, parseNostrConnectURI } from '@nostter/nostr-protocol';
import { NostrConnect } from 'nostr-tools/kinds';
import { type ClientMetadata, toBunkerURL } from 'nostr-tools/nip46';
import { type Event, type EventTemplate, verifyEvent } from 'nostr-tools/pure';
import { type EventPacket, NoopSigner, type Publication, RxNostr, RxRelays } from 'rx-nostr';
import { uniq } from 'rx-nostr/operators';
import type { Subscription } from 'rxjs';

export type { ClientMetadata } from 'nostr-tools/nip46';

export interface Encryption {
	encrypt(pubkey: string, plaintext: string): Promise<string>;
	decrypt(pubkey: string, ciphertext: string): Promise<string>;
}

export interface Signer {
	getPublicKey(): Promise<string>;
	signEvent(event: EventTemplate): Promise<Event>;
	readonly nip04?: Encryption;
	readonly nip44: Encryption;
}

export interface ClientSession {
	pubkey: string;
	relays: string[];
	metadata?: ClientMetadata;
}

export interface RemoteSignerOptions {
	signer: Signer;
	communicationSigner?: Signer;
	relays: readonly string[];
	/** A shared client configured to verify event signatures. */
	rxNostr?: RxNostr;
	sessions?: readonly ClientSession[];
	onSessionsChange?: (sessions: ClientSession[]) => void;
	/** Reports background failures after startup. */
	onError?: (error: Error) => void;
}

function copySession(session: ClientSession): ClientSession {
	const { pubkey, relays, metadata } = session;
	return { pubkey, relays: [...relays], ...(metadata && { metadata: { ...metadata } }) };
}

function parseJson(value: string): unknown {
	try {
		return JSON.parse(value);
	} catch {
		return undefined;
	}
}

export class RemoteSigner {
	readonly #options: Omit<RemoteSignerOptions, 'sessions'> & { communicationSigner: Signer };
	#startup?: Promise<void>;
	#subscription?: Subscription;
	#connection?: { pubkey: string; rxNostr: RxNostr; relays: RxRelays };
	readonly #sessions = new Map<string, ClientSession>();
	readonly #secrets = new Set<string>();
	readonly #publications = new Set<Publication>();
	#disposed = false;

	constructor({ sessions, ...options }: RemoteSignerOptions) {
		if (options.relays.length === 0) {
			throw new Error('Remote signer requires at least one relay.');
		}
		this.#options = {
			...options,
			relays: [...options.relays],
			communicationSigner: options.communicationSigner ?? options.signer
		};
		for (const session of sessions ?? []) {
			this.#sessions.set(session.pubkey, copySession(session));
		}
	}

	start(): Promise<void> {
		if (this.#disposed) {
			return Promise.reject(new Error('Remote signer is disposed.'));
		}
		// Store the promise before calling the caller-supplied signer.
		return (this.#startup ??= Promise.resolve().then(() => this.#start()));
	}

	dispose(): void {
		if (this.#disposed) {
			return;
		}
		this.#disposed = true;
		this.#secrets.clear();
		try {
			this.#subscription?.unsubscribe();
			this.#connection?.relays.dispose();
			for (const publication of this.#publications) {
				publication.cancel();
			}
		} finally {
			if (!this.#options.rxNostr) {
				this.#connection?.rxNostr.dispose();
			}
		}
	}

	createBunkerUrl(): string {
		const { pubkey } = this.#runningConnection();
		const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
			byte.toString(16).padStart(2, '0')
		).join('');
		const url = toBunkerURL({ pubkey, relays: [...this.#options.relays], secret });
		this.#secrets.add(secret);
		return url;
	}

	revokeBunkerUrl(url: string): boolean {
		const { pubkey } = this.#runningConnection();
		let invitation: URL;
		try {
			invitation = new URL(url);
		} catch {
			return false;
		}
		const secret = invitation.searchParams.get('secret');
		return (
			invitation.protocol === 'bunker:' &&
			invitation.host === pubkey &&
			!!secret &&
			this.#secrets.delete(secret)
		);
	}

	async connect(url: string): Promise<void> {
		this.#runningConnection();
		const invitation = parseNostrConnectURI(url);
		if (!invitation) {
			throw new Error('Invalid nostrconnect URL.');
		}
		const { clientPubkey, relays, secret, name, url: website, image } = invitation;
		const session: ClientSession = {
			pubkey: clientPubkey,
			relays,
			...(name !== undefined || website !== undefined || image !== undefined
				? {
						metadata: {
							...(name !== undefined && { name }),
							...(website !== undefined && { url: website }),
							...(image !== undefined && { image })
						}
					}
				: {})
		};
		try {
			this.#sessions.set(session.pubkey, session);
			this.#sessionsChanged();
			await this.#respond(session.relays, session.pubkey, { id: secret, result: secret });
		} catch {
			throw new Error('Remote signer failed to send the connection response.');
		}
	}

	getSessions(): ClientSession[] {
		this.#runningConnection();
		return Array.from(this.#sessions.values(), copySession);
	}

	revoke(pubkey: string): boolean {
		this.#runningConnection();
		if (!this.#sessions.delete(pubkey)) {
			return false;
		}
		this.#sessionsChanged();
		return true;
	}

	#runningConnection() {
		if (this.#disposed || !this.#subscription || !this.#connection) {
			throw new Error('Remote signer is not running.');
		}
		return this.#connection;
	}

	#relayUrls(): string[] {
		return [
			...this.#options.relays,
			...Array.from(this.#sessions.values()).flatMap(({ relays }) => relays)
		];
	}

	#sessionsChanged(): void {
		this.#runningConnection().relays.replace(...this.#relayUrls());
		try {
			this.#options.onSessionsChange?.(this.getSessions());
		} catch {
			this.#reportError('Remote signer session notification failed.');
		}
	}

	#reportError(message: string): void {
		try {
			this.#options.onError?.(new Error(message));
		} catch {
			// An observer failure must not interrupt protocol processing.
		}
	}

	async #receive({ event, from }: EventPacket): Promise<void> {
		const { pubkey } = this.#runningConnection();
		const plaintext = await this.#options.communicationSigner.nip44.decrypt(
			event.pubkey,
			event.content
		);
		if (this.#disposed) {
			return;
		}

		const request = parseJson(plaintext);
		if (
			!request ||
			typeof request !== 'object' ||
			!('id' in request) ||
			typeof request.id !== 'string' ||
			!request.id
		) {
			return;
		}
		const { id } = request;
		const session = this.#sessions.get(event.pubkey);
		let relays = session?.relays;
		let error: string | undefined;
		if (
			!('method' in request) ||
			typeof request.method !== 'string' ||
			!request.method ||
			!('params' in request) ||
			!Array.isArray(request.params) ||
			!request.params.every((param): param is string => typeof param === 'string')
		) {
			error = 'Invalid request.';
		} else if (request.method !== 'connect') {
			error = session ? 'Unsupported method.' : 'Unauthorized.';
		} else {
			const authorization = this.#authorizeConnection(event.pubkey, pubkey, request.params);
			if (typeof authorization === 'string') {
				error = authorization;
			} else {
				relays = authorization.relays;
			}
		}
		if (!this.#disposed) {
			await this.#respond(
				relays ?? [from],
				event.pubkey,
				error ? { id, error } : { id, result: 'ack' }
			);
		}
	}

	#authorizeConnection(
		clientPubkey: string,
		communicationPubkey: string,
		[destination, secret, , metadata]: string[]
	): ClientSession | string {
		if (destination !== communicationPubkey) {
			return 'Invalid connect destination.';
		}
		const existing = this.#sessions.get(clientPubkey);
		if (existing) {
			return existing;
		}
		if (!secret || !this.#secrets.delete(secret)) {
			return 'Unauthorized.';
		}
		const client = metadata ? parseNip46ClientMetadata(metadata) : undefined;
		const session = {
			pubkey: clientPubkey,
			relays: [...this.#options.relays],
			...(client && { metadata: client })
		};
		this.#sessions.set(clientPubkey, session);
		this.#sessionsChanged();
		return session;
	}

	async #respond(
		relays: readonly string[],
		pubkey: string,
		response: { id: string } & ({ result: string } | { error: string })
	): Promise<void> {
		const { rxNostr } = this.#runningConnection();
		const signer = this.#options.communicationSigner;
		const content = await signer.nip44.encrypt(pubkey, JSON.stringify(response));
		this.#runningConnection();
		const event = await signer.signEvent({
			kind: NostrConnect,
			created_at: Math.floor(Date.now() / 1000),
			tags: [['p', pubkey]],
			content
		});
		this.#runningConnection();
		const publication = rxNostr.publish(relays, event, {
			signer: new NoopSigner(),
			linger: 0,
			weak: false
		});
		this.#publications.add(publication);
		const release = () => this.#publications.delete(publication);
		publication.subscribe({ complete: release, error: release });
		if (this.#disposed) {
			publication.cancel();
		}
		await publication.waitFor('any');
		this.#runningConnection();
	}

	async #start(): Promise<void> {
		try {
			if (this.#disposed) {
				throw new Error();
			}
			const pubkey = await this.#options.communicationSigner.getPublicKey();
			if (this.#disposed) {
				throw new Error();
			}

			const relays = new RxRelays(this.#relayUrls());
			try {
				this.#connection = {
					pubkey,
					relays,
					rxNostr:
						this.#options.rxNostr ??
						new RxNostr({
							verifier: { verifyEvent: async (event) => verifyEvent(event) }
						})
				};
			} catch (error) {
				relays.dispose();
				throw error;
			}

			const onTermination = () => {
				// Synchronous termination is reported by start(), after subscribe() returns.
				if (!this.#subscription || this.#disposed) {
					return;
				}
				this.dispose();
				this.#reportError('Remote signer subscription terminated.');
			};

			const subscription = this.#connection.rxNostr
				.forward(
					relays,
					{ kinds: [NostrConnect], '#p': [pubkey] },
					{ skipValidateFilterMatching: false, weak: false }
				)
				.pipe(uniq())
				.subscribe({
					next: (packet) => {
						void this.#receive(packet).catch(() => {
							if (!this.#disposed) {
								this.#reportError('Remote signer request processing failed.');
							}
						});
					},
					error: onTermination,
					complete: onTermination
				});

			if (this.#disposed || subscription.closed) {
				subscription.unsubscribe();
				throw new Error();
			}
			this.#subscription = subscription;
		} catch {
			const message = this.#disposed
				? 'Remote signer was disposed during startup.'
				: 'Remote signer failed to start.';
			this.dispose();
			throw new Error(message);
		}
	}
}
