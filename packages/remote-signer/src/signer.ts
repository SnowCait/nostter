import type { Event, EventTemplate } from 'nostr-tools/pure';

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
