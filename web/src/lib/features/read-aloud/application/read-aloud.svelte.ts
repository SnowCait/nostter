import type * as Nostr from 'nostr-typedef';
import { get } from 'svelte/store';
import { _ } from 'svelte-i18n';
import { nip19 } from 'nostr-tools';
import { metadataStore } from '$lib/cache/Events';
import { Content } from '$lib/Content';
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
		const metadata = get(metadataStore);
		const translate = get(_);
		const name = resolveProfileDisplayName(event.pubkey, metadata.get(event.pubkey)).text;
		const content = Content.parse(event.content, event.tags)
			.map((token) => {
				if (token.type === 'hashtag') {
					return token.text.slice(1);
				}
				if (token.type === 'url' && token.text.toLowerCase().startsWith('https://')) {
					return translate('timeline.read_aloud_link');
				}
				if (token.type !== 'reference' || !token.text.startsWith('nostr:')) {
					return token.text;
				}
				let decoded: ReturnType<typeof nip19.decode>;
				try {
					decoded = nip19.decode(token.text.slice('nostr:'.length));
				} catch {
					return token.text;
				}
				switch (decoded.type) {
					case 'npub':
					case 'nprofile': {
						const pubkey = decoded.type === 'npub' ? decoded.data : decoded.data.pubkey;
						return resolveProfileDisplayName(
							pubkey,
							metadata.get(pubkey),
							translate('timeline.read_aloud_user')
						).text;
					}
					case 'note':
					case 'nevent':
					case 'naddr':
						return translate('timeline.read_aloud_quote');
					default:
						return token.text;
				}
			})
			.join('');
		window.speechSynthesis.speak(new SpeechSynthesisUtterance(`${name}。${content}`));
	}
};
