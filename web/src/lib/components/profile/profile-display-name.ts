import { alternativeName, type Metadata } from '$lib/Items';
import { getPrivateNickname } from '$lib/features/private-nicknames/application/private-nicknames.svelte';

export function resolveProfileDisplayName(
	pubkey: string,
	metadata: Metadata | undefined,
	{ fallback, multiline = false }: { fallback?: string; multiline?: boolean } = {}
): { text: string; tags?: string[][] } {
	const nickname = getPrivateNickname(pubkey);
	const name =
		nickname !== undefined
			? { text: nickname }
			: metadata !== undefined
				? { text: metadata.getDisplayName(fallback), tags: metadata.event.tags }
				: { text: fallback ?? alternativeName(pubkey) };
	return {
		...name,
		text: multiline
			? name.text
			: (name.text.split(/\r\n|\r|\n/).find((line) => line.trim()) ?? '')
	};
}
