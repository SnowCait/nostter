import { NostrConnect } from 'nostr-tools/kinds';
import { type Event, type EventTemplate, verifyEvent } from 'nostr-tools/pure';
import { RxNostr } from 'rx-nostr';
import type { Subscription } from 'rxjs';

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

export interface RemoteSignerOptions {
	signer: Signer;
	communicationSigner?: Signer;
	relays: readonly string[];
	/** A shared client configured to verify event signatures. */
	rxNostr?: RxNostr;
	/** Reports fatal subscription failures after startup. */
	onError?: (error: Error) => void;
}

export class RemoteSigner {
	readonly #options: RemoteSignerOptions & { communicationSigner: Signer };
	#startup?: Promise<void>;
	#subscription?: Subscription;
	#ownedRxNostr?: RxNostr;
	#disposed = false;

	constructor(options: RemoteSignerOptions) {
		if (options.relays.length === 0) {
			throw new Error('Remote signer requires at least one relay.');
		}
		this.#options = {
			...options,
			relays: [...options.relays],
			communicationSigner: options.communicationSigner ?? options.signer
		};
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
		try {
			this.#subscription?.unsubscribe();
		} finally {
			this.#ownedRxNostr?.dispose();
		}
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

			const rxNostr =
				this.#options.rxNostr ??
				(this.#ownedRxNostr = new RxNostr({
					verifier: { verifyEvent: async (event) => verifyEvent(event) }
				}));

			const onTermination = () => {
				// Synchronous termination is reported by start(), after subscribe() returns.
				if (!this.#subscription || this.#disposed) {
					return;
				}
				this.dispose();
				this.#options.onError?.(new Error('Remote signer subscription terminated.'));
			};

			const subscription = rxNostr
				.forward(
					this.#options.relays,
					{ kinds: [NostrConnect], '#p': [pubkey] },
					{ skipValidateFilterMatching: false, weak: false }
				)
				.subscribe({ error: onTermination, complete: onTermination });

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
