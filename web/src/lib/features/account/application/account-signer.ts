import { get } from 'svelte/store';
import { createViaTag } from '$lib/author/Via';
import { getAccountLocalPreferences } from '$lib/preferences/AccountLocalPreferences';
import type { Signer } from '$lib/nostr/signing/signer';

export function createAccountSigner(signer: Signer, pubkey: string): Signer {
	const preferences = getAccountLocalPreferences(pubkey);
	// The persisted store listens for other tabs only while it has a subscriber.
	const unsubscribe = preferences.subscribe(() => {});
	return {
		getPublicKey: () => signer.getPublicKey(),
		signEvent: (event) => {
			const tags = event.tags.filter(([name]) => name !== 'client');
			if (get(preferences).via) {
				tags.push(createViaTag());
			}
			return signer.signEvent({ ...event, tags });
		},
		get nip04() {
			return signer.nip04;
		},
		get nip44() {
			return signer.nip44;
		},
		dispose: async () => {
			unsubscribe();
			await signer.dispose?.();
		}
	};
}
