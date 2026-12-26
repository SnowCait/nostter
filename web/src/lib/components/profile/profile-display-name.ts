import { alternativeName, type Metadata } from '$lib/Items';
import { getPrivateNickname } from '$lib/features/private-nicknames/application/private-nicknames.svelte';

export function resolveProfileDisplayName(
	pubkey: string,
	metadata: Metadata | undefined,
	fallback?: string
): { text: string; tags?: string[][] } {
	const nickname = getPrivateNickname(pubkey);
	if (nickname !== undefined) {
		return { text: nickname };
	}
	if (metadata !== undefined) {
		return { text: metadata.getDisplayName(fallback), tags: metadata.event.tags };
	}
	return { text: fallback ?? alternativeName(pubkey) };
}
