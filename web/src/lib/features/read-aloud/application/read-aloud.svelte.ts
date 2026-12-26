import type * as Nostr from 'nostr-typedef';
import { get } from 'svelte/store';
import { metadataStore } from '$lib/cache/Events';
import { resolveProfileDisplayName } from '$lib/components/profile/profile-display-name';

let enabled = $state(false);

export const readAloud = {
	get enabled(): boolean {
		return enabled;
	},
	get supported(): boolean {
		return (
			typeof window !== 'undefined' &&
			'speechSynthesis' in window &&
			typeof window.SpeechSynthesisUtterance === 'function'
		);
	},
	setEnabled(value: boolean): void {
		if (!value) {
			if (enabled) {
				window.speechSynthesis.cancel();
			}
			enabled = false;
		} else if (this.supported) {
			enabled = true;
		}
	},
	speak(event: Nostr.Event): void {
		if (!enabled) {
			return;
		}
		const name = resolveProfileDisplayName(
			event.pubkey,
			get(metadataStore).get(event.pubkey)
		).text;
		window.speechSynthesis.speak(new SpeechSynthesisUtterance(`${name}。${event.content}`));
	}
};
