import { appName } from '$lib/app';
import { type Metadata, robohash } from '$lib/Items';

export function profilePageHead(metadata?: Metadata) {
	return {
		title: `${appName} - ${metadata?.displayName ?? 'ghost'}`,
		description: metadata?.about.replaceAll('\n', ' ') ?? '',
		...(metadata === undefined
			? {}
			: { image: metadata.picture ?? robohash(metadata.event.pubkey) })
	};
}
